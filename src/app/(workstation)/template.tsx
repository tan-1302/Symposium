/**
 * Remounts on route changes inside the workstation shell so every workspace
 * route receives a coordinated fade/translation entrance while the shell,
 * sidebar and toolbar persist without remounting. Navigation is never delayed.
 */
export default function WorkstationTemplate({
  children,
}: {
  children: React.ReactNode;
}) {
  return <div className="page-transition">{children}</div>;
}
