{
  "targets": [{
    "target_name": "hex_blur",
    "conditions": [["OS=='win'", {
      "sources": ["native/hex_blur.cpp"],
      "defines": ["NAPI_VERSION=8"],
      "libraries": ["d2d1.lib", "dwmapi.lib", "CoreMessaging.lib", "windowsapp.lib", "comctl32.lib"],
      "msvs_settings": {
        "VCCLCompilerTool": { "ExceptionHandling": 1 }
      }
    }]]
  }]
}
