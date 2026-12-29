const sameBounds = (a, b) => ["x", "y", "width", "height"].every((key) => a[key] === b[key]);

// A window's blur only takes in what is behind its own shape, so separate blurs do not blend where
// two windows meet. One member, the carrier, draws the blur of the others too and stays below them.
// Returns the carrier if it draws for anyone.
export function shareBlur(members) {
  const [carrier, ...rest] = members.filter((member) => member.canShare());
  // A carrier cannot draw outside its own window, such as on another display.
  const lenders = rest.filter((member) => sameBounds(member.getBounds(), carrier.getBounds()));
  // The lenders stop drawing first, so two blurs never lie on top of each other.
  for (const member of lenders) member.share([], true);
  for (const member of members) {
    if (!lenders.includes(member)) member.share(member === carrier ? lenders : [], false);
  }
  return lenders.length ? carrier : null;
}
