/**
 * The project logo in one colour: a game card with an open padlock and a row of contacts,
 * a second card peeking out behind it. The lock and contacts are cut out of the card so the
 * icon follows Steam's currentColor. Every copy draws the same mask, so a shared id is safe.
 */
export function LogoMark() {
  const pins = [7.5, 10.3, 13.1, 15.9, 18.7];
  return <svg aria-hidden="true" width="1em" height="1em" viewBox="0 0 24 24" style={{ flex: "0 0 auto" }}>
    <mask id="creamdeck-logo-cutout" maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24">
      <rect width="24" height="24" fill="#fff" />
      <rect x="10" y="11.8" width="8" height="5.8" rx="1.3" fill="#000" />
      <path d="M11.6 12.3V9.6a2.4 2.4 0 0 1 4.8 0v.7" fill="none" stroke="#000" strokeWidth="1.7" strokeLinecap="round" />
      <path d="M14 13.2a1.1 1.1 0 0 1 .6 2l.3 1.3h-1.8l.3-1.3a1.1 1.1 0 0 1 .6-2Z" fill="#fff" />
      {pins.map(x => <rect key={x} x={x} y="19.4" width="1.8" height="1.7" rx=".3" fill="#000" />)}
    </mask>
    <g fill="currentColor">
      <path d="M1.5 18.5V4.5a3 3 0 0 1 3-3h12a2.2 2.2 0 0 1 2.2 2.2H8a4.3 4.3 0 0 0-4.3 4.3v10.5a1.1 1.1 0 0 1-2.2 0Z" />
      <rect x="5" y="5" width="18" height="18" rx="3" mask="url(#creamdeck-logo-cutout)" />
    </g>
  </svg>;
}
