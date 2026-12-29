// Draws the Windows blur behind the page, clipped to a set of polygons.
// Windows' ready-made blur effects always fill the whole window, so this uses Windows.UI.Composition directly.
#include <unknwn.h>
#include <windows.h>
#include <dwmapi.h>
#include <commctrl.h>
#include <d2d1.h>
#include <DispatcherQueue.h>
#include <windows.graphics.interop.h>
#include <windows.ui.composition.interop.h>
#include <winrt/Windows.Foundation.h>
#include <winrt/Windows.Graphics.h>
#include <winrt/Windows.System.h>
#include <winrt/Windows.UI.Composition.h>
#include <winrt/Windows.UI.Composition.Desktop.h>
#include <node_api.h>
#include <map>
#include <vector>

namespace composition = winrt::Windows::UI::Composition;
namespace desktop = ABI::Windows::UI::Composition::Desktop;

namespace {

struct Geometry : winrt::implements<Geometry, winrt::Windows::Graphics::IGeometrySource2D,
                                    ABI::Windows::Graphics::IGeometrySource2DInterop> {
  winrt::com_ptr<ID2D1PathGeometry> path;

  HRESULT __stdcall GetGeometry(ID2D1Geometry** value) noexcept override {
    path.copy_to(reinterpret_cast<ID2D1PathGeometry**>(value));
    return S_OK;
  }

  HRESULT __stdcall TryGetGeometryUsingFactory(ID2D1Factory*, ID2D1Geometry**) noexcept override {
    return E_NOTIMPL;
  }
};

struct Backdrop {
  composition::Desktop::DesktopWindowTarget target{nullptr};
  composition::SpriteVisual visual{nullptr};
};

winrt::Windows::System::DispatcherQueueController queueController{nullptr};
composition::Compositor compositor{nullptr};
winrt::com_ptr<ID2D1Factory> factory;
std::map<HWND, Backdrop> backdrops;

void createCompositor() {
  if (compositor) return;
  if (!winrt::Windows::System::DispatcherQueue::GetForCurrentThread()) {
    DispatcherQueueOptions options{sizeof(options), DQTYPE_THREAD_CURRENT, DQTAT_COM_NONE};
    winrt::check_hresult(CreateDispatcherQueueController(options,
      reinterpret_cast<ABI::Windows::System::IDispatcherQueueController**>(winrt::put_abi(queueController))));
  }
  winrt::check_hresult(D2D1CreateFactory(D2D1_FACTORY_TYPE_SINGLE_THREADED, factory.put()));
  compositor = composition::Compositor();
}

Backdrop& backdropFor(HWND hwnd) {
  auto found = backdrops.find(hwnd);
  if (found != backdrops.end()) return found->second;

  const BOOL enabled = TRUE;
  winrt::check_hresult(DwmSetWindowAttribute(hwnd, DWMWA_USE_HOSTBACKDROPBRUSH, &enabled, sizeof(enabled)));
  Backdrop backdrop;
  auto interop = compositor.as<desktop::ICompositorDesktopInterop>();
  winrt::check_hresult(interop->CreateDesktopWindowTarget(hwnd, FALSE,
    reinterpret_cast<desktop::IDesktopWindowTarget**>(winrt::put_abi(backdrop.target))));
  backdrop.visual = compositor.CreateSpriteVisual();
  backdrop.visual.RelativeSizeAdjustment({1.0f, 1.0f});
  backdrop.visual.Brush(compositor.CreateHostBackdropBrush());
  backdrop.target.Root(backdrop.visual);
  return backdrops.emplace(hwnd, backdrop).first->second;
}

// points holds x,y pairs in physical pixels; every `sides` pairs form one polygon.
void setPolygons(HWND hwnd, const float* points, size_t count, size_t sides) {
  createCompositor();
  auto geometry = winrt::make_self<Geometry>();
  winrt::check_hresult(factory->CreatePathGeometry(geometry->path.put()));
  winrt::com_ptr<ID2D1GeometrySink> sink;
  winrt::check_hresult(geometry->path->Open(sink.put()));
  sink->SetFillMode(D2D1_FILL_MODE_WINDING);
  for (size_t first = 0; first + sides <= count; first += sides) {
    const float* polygon = points + first * 2;
    sink->BeginFigure({polygon[0], polygon[1]}, D2D1_FIGURE_BEGIN_FILLED);
    for (size_t corner = 1; corner < sides; corner++) {
      sink->AddLine({polygon[corner * 2], polygon[corner * 2 + 1]});
    }
    sink->EndFigure(D2D1_FIGURE_END_CLOSED);
  }
  winrt::check_hresult(sink->Close());

  composition::CompositionPath path(geometry.as<winrt::Windows::Graphics::IGeometrySource2D>());
  backdropFor(hwnd).visual.Clip(compositor.CreateGeometricClip(compositor.CreatePathGeometry(path)));
}

// The windows that each hooked window has to stay under.
std::map<HWND, std::vector<HWND>> above;

// Reorders while Windows is still raising the window, so it is never shown on top of the others.
LRESULT CALLBACK keepBelowProc(HWND hwnd, UINT message, WPARAM wParam, LPARAM lParam, UINT_PTR, DWORD_PTR) {
  if (message == WM_WINDOWPOSCHANGING) {
    auto position = reinterpret_cast<WINDOWPOS*>(lParam);
    auto found = above.find(hwnd);
    if (found != above.end() && !(position->flags & SWP_NOZORDER) && !IsIconic(hwnd)) {
      for (HWND other : found->second) {
        SetWindowPos(other, HWND_TOP, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
      }
      // The one raised first is now the lowest of them.
      position->hwndInsertAfter = found->second.front();
    }
  }
  return DefSubclassProc(hwnd, message, wParam, lParam);
}

void keepBelow(HWND hwnd, std::vector<HWND> others) {
  if (others.empty()) {
    if (above.erase(hwnd)) RemoveWindowSubclass(hwnd, keepBelowProc, 0);
    return;
  }
  if (!SetWindowSubclass(hwnd, keepBelowProc, 0, 0)) winrt::throw_last_error();
  above[hwnd] = std::move(others);
}

// Makes Windows ask the window for its taskbar and Alt+Tab pictures instead of copying the whole window.
void enablePreview(HWND hwnd) {
  const BOOL enabled = TRUE;
  winrt::check_hresult(DwmSetWindowAttribute(hwnd, DWMWA_FORCE_ICONIC_REPRESENTATION, &enabled, sizeof(enabled)));
  winrt::check_hresult(DwmSetWindowAttribute(hwnd, DWMWA_HAS_ICONIC_BITMAP, &enabled, sizeof(enabled)));
}

// pixels holds premultiplied BGRA rows from the top. The live preview is what shows when hovering the thumbnail.
void setPreview(HWND hwnd, const void* pixels, int width, int height, bool live) {
  BITMAPINFO info{};
  info.bmiHeader = {sizeof(BITMAPINFOHEADER), width, -height, 1, 32, BI_RGB};
  void* bits = nullptr;
  HBITMAP bitmap = CreateDIBSection(nullptr, &info, DIB_RGB_COLORS, &bits, nullptr, 0);
  if (!bitmap) winrt::throw_last_error();
  memcpy(bits, pixels, static_cast<size_t>(width) * height * 4);
  const HRESULT result = live ? DwmSetIconicLivePreviewBitmap(hwnd, bitmap, nullptr, 0)
                              : DwmSetIconicThumbnail(hwnd, bitmap, 0);
  DeleteObject(bitmap);
  winrt::check_hresult(result);
}

HWND windowHandle(napi_env env, napi_value value) {
  void* data = nullptr;
  size_t length = 0;
  if (napi_get_buffer_info(env, value, &data, &length) != napi_ok || length != sizeof(HWND)) return nullptr;
  return *static_cast<HWND*>(data);
}

// enablePreview(handle: Buffer)
napi_value EnablePreview(napi_env env, napi_callback_info info) {
  size_t argc = 1;
  napi_value argv[1];
  napi_get_cb_info(env, info, &argc, argv, nullptr, nullptr);
  HWND hwnd = argc == 1 ? windowHandle(env, argv[0]) : nullptr;
  if (!hwnd) {
    napi_throw_type_error(env, nullptr, "Expected a window handle");
    return nullptr;
  }
  try {
    enablePreview(hwnd);
  } catch (const winrt::hresult_error& error) {
    napi_throw_error(env, nullptr, winrt::to_string(error.message()).c_str());
  }
  return nullptr;
}

// setPreview(handle: Buffer, pixels: Buffer, width: number, height: number, live: boolean)
napi_value SetPreview(napi_env env, napi_callback_info info) {
  size_t argc = 5;
  napi_value argv[5];
  napi_get_cb_info(env, info, &argc, argv, nullptr, nullptr);
  void* pixels = nullptr;
  size_t length = 0;
  int32_t width = 0;
  int32_t height = 0;
  bool live = false;
  HWND hwnd = argc == 5 ? windowHandle(env, argv[0]) : nullptr;
  if (!hwnd || napi_get_buffer_info(env, argv[1], &pixels, &length) != napi_ok
      || napi_get_value_int32(env, argv[2], &width) != napi_ok || napi_get_value_int32(env, argv[3], &height) != napi_ok
      || napi_get_value_bool(env, argv[4], &live) != napi_ok || width <= 0 || height <= 0
      || length != static_cast<size_t>(width) * height * 4) {
    napi_throw_type_error(env, nullptr, "Expected a window handle, pixels, a width, a height and a flag");
    return nullptr;
  }
  try {
    setPreview(hwnd, pixels, width, height, live);
  } catch (const winrt::hresult_error& error) {
    napi_throw_error(env, nullptr, winrt::to_string(error.message()).c_str());
  }
  return nullptr;
}

// invalidatePreview(handle: Buffer), so that Windows asks for the pictures again.
napi_value InvalidatePreview(napi_env env, napi_callback_info info) {
  size_t argc = 1;
  napi_value argv[1];
  napi_get_cb_info(env, info, &argc, argv, nullptr, nullptr);
  HWND hwnd = argc == 1 ? windowHandle(env, argv[0]) : nullptr;
  if (hwnd) DwmInvalidateIconicBitmaps(hwnd);
  return nullptr;
}

// update(handle: Buffer, points: Float32Array, sides: number)
napi_value Update(napi_env env, napi_callback_info info) {
  size_t argc = 3;
  napi_value argv[3];
  napi_get_cb_info(env, info, &argc, argv, nullptr, nullptr);
  napi_typedarray_type type;
  size_t length = 0;
  void* data = nullptr;
  uint32_t sides = 0;
  HWND hwnd = argc == 3 ? windowHandle(env, argv[0]) : nullptr;
  if (!hwnd || napi_get_typedarray_info(env, argv[1], &type, &length, &data, nullptr, nullptr) != napi_ok
      || type != napi_float32_array || napi_get_value_uint32(env, argv[2], &sides) != napi_ok || sides < 3) {
    napi_throw_type_error(env, nullptr, "Expected a window handle, a Float32Array and a side count");
    return nullptr;
  }
  try {
    setPolygons(hwnd, static_cast<const float*>(data), length / 2, sides);
  } catch (const winrt::hresult_error& error) {
    napi_throw_error(env, nullptr, winrt::to_string(error.message()).c_str());
  }
  return nullptr;
}

// keepBelow(handle: Buffer, others: Buffer[]), an empty list lets the window be raised normally again.
napi_value KeepBelow(napi_env env, napi_callback_info info) {
  size_t argc = 2;
  napi_value argv[2];
  napi_get_cb_info(env, info, &argc, argv, nullptr, nullptr);
  uint32_t length = 0;
  HWND hwnd = argc == 2 ? windowHandle(env, argv[0]) : nullptr;
  if (!hwnd || napi_get_array_length(env, argv[1], &length) != napi_ok) {
    napi_throw_type_error(env, nullptr, "Expected a window handle and an array of window handles");
    return nullptr;
  }
  std::vector<HWND> others;
  for (uint32_t index = 0; index < length; index++) {
    napi_value item;
    napi_get_element(env, argv[1], index, &item);
    if (HWND other = windowHandle(env, item)) others.push_back(other);
  }
  try {
    keepBelow(hwnd, std::move(others));
  } catch (const winrt::hresult_error& error) {
    napi_throw_error(env, nullptr, winrt::to_string(error.message()).c_str());
  }
  return nullptr;
}

// remove(handle: Buffer)
napi_value Remove(napi_env env, napi_callback_info info) {
  size_t argc = 1;
  napi_value argv[1];
  napi_get_cb_info(env, info, &argc, argv, nullptr, nullptr);
  if (argc == 1) above.erase(windowHandle(env, argv[0]));
  auto found = backdrops.find(argc == 1 ? windowHandle(env, argv[0]) : nullptr);
  if (found != backdrops.end()) {
    found->second.target.Close();
    backdrops.erase(found);
  }
  return nullptr;
}

}  // namespace

NAPI_MODULE_INIT() {
  const napi_property_descriptor properties[] = {
    {"update", nullptr, Update, nullptr, nullptr, nullptr, napi_enumerable, nullptr},
    {"remove", nullptr, Remove, nullptr, nullptr, nullptr, napi_enumerable, nullptr},
    {"enablePreview", nullptr, EnablePreview, nullptr, nullptr, nullptr, napi_enumerable, nullptr},
    {"setPreview", nullptr, SetPreview, nullptr, nullptr, nullptr, napi_enumerable, nullptr},
    {"invalidatePreview", nullptr, InvalidatePreview, nullptr, nullptr, nullptr, napi_enumerable, nullptr},
    {"keepBelow", nullptr, KeepBelow, nullptr, nullptr, nullptr, napi_enumerable, nullptr},
  };
  napi_define_properties(env, exports, 6, properties);
  return exports;
}
