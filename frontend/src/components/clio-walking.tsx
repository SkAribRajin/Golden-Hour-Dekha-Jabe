const LINE = { stroke: '#07080b', strokeWidth: 2, strokeLinejoin: 'round', strokeLinecap: 'round' } as const;
const STEEL = '#3d4459';
const DARK_STEEL = '#2b3142';
const GREEN = '#3c5f54';
const MINT = '#7db8a2';
const GOLD = '#d19a45';
const GLOW = 'var(--color-clio)';

/** Clio from the side, in the colours of her portrait. She is drawn in parts, so that her legs, arms and tail can move. */
export function ClioWalking({ height }: { height: number }) {
  return (
    <svg viewBox="0 0 100 116" height={height} width={(height * 100) / 116} aria-hidden className="block overflow-visible">
      <g className="clio-body">
        <g className="clio-tail">
          <path d="M34 78C18 80 10 70 13 54" fill="none" stroke={LINE.stroke} strokeWidth="10" strokeLinecap="round" />
          <path d="M34 78C18 80 10 70 13 54" fill="none" stroke={STEEL} strokeWidth="6" strokeDasharray="5 1.5" />
          <circle cx="13" cy="51" r="5" fill={GLOW} {...LINE} />
        </g>
        <Arm className="clio-limb clio-limb-b" isFar />
      </g>
      <Leg className="clio-limb clio-limb-a" isFar />
      <Leg className="clio-limb clio-limb-b" />
      <g className="clio-body">
        <path d="M36 56H62L66 80 58 90H38L32 80Z" fill={GREEN} {...LINE} />
        <rect x="50" y="62" width="12" height="11" rx="2" fill={DARK_STEEL} {...LINE} />
        <path d="M52.5 68H55L56.5 65 58 70 59.5 68" fill="none" stroke={GLOW} strokeWidth="1.3" />
        <path d="M44 83H60L57 89H46Z" fill={GOLD} {...LINE} />
        <Arm className="clio-limb clio-limb-a" />
        <path d="M30 26 27 4 46 16Z" fill={STEEL} {...LINE} /><path d="M33 20 31.5 10.5 40 16Z" fill={GLOW} opacity="0.7" />
        <path d="M58 15 74 3 76 25Z" fill={STEEL} {...LINE} /><path d="M65 15 71.5 9.5 72.5 18Z" fill={GLOW} opacity="0.7" />
        <path d="M52 15V4" stroke={MINT} strokeWidth="2.5" /><circle cx="52" cy="3" r="2.8" fill="var(--color-urgent)" {...LINE} strokeWidth="1.3" />
        <path d="M32 17 42 12H68L82 22 84 46 74 56H36L24 47V27Z" fill={STEEL} {...LINE} />
        <path d="M46 12H60L62 21H45Z" fill={GOLD} {...LINE} />
        <circle cx="32" cy="38" r="7" fill={GREEN} {...LINE} /><circle cx="32" cy="38" r="3.2" fill={GLOW} />
        <path d="M44 25H82L86 31V42L80 47H46L42 41V29Z" fill="#141b2b" stroke={GOLD} strokeWidth="3" strokeLinejoin="round" />
        <g className="clio-eyes" fill={GLOW}><ellipse cx="58" cy="35" rx="4" ry="5.5" /><ellipse cx="76" cy="35" rx="3.4" ry="5.5" /></g>
        <circle cx="59.5" cy="33" r="1.4" fill="#fff" /><circle cx="77" cy="33" r="1.2" fill="#fff" />
        <path d="M64 43H80L86 47 83 55H66L62 49Z" fill={MINT} {...LINE} />
        <path d="M75 45H81L78 48.500Z" fill="var(--color-urgent)" /><path d="M70 51C73 53 76 53 78 50.5" fill="none" {...LINE} strokeWidth="1.4" />
      </g>
    </svg>
  );
}

function Leg({ className, isFar = false }: { className: string; isFar?: boolean }) {
  const x = isFar ? 54 : 44;
  return (
    <g className={className} style={{ transformOrigin: `${x}px 86px` }} opacity={isFar ? 0.75 : 1}>
      <path d={`M${x - 7} 84H${x + 7}L${x + 5} 100H${x - 5}Z`} fill={DARK_STEEL} {...LINE} />
      <path d={`M${x - 7} 100H${x + 8}L${x + 14} 107V112H${x - 7}Z`} fill={MINT} {...LINE} />
    </g>
  );
}

function Arm({ className, isFar = false }: { className: string; isFar?: boolean }) {
  const x = isFar ? 58 : 42;
  return (
    <g className={className} style={{ transformOrigin: `${x}px 61px` }} opacity={isFar ? 0.75 : 1}>
      <path d={`M${x - 4} 60H${x + 4}V76H${x - 4}Z`} fill={STEEL} {...LINE} />
      <circle cx={x} cy="61" r="5" fill={STEEL} {...LINE} /><circle cx={x} cy="61" r="1.8" fill={GLOW} />
      <path d={`M${x - 5} 75H${x + 5}V82H${x - 5}Z`} fill={GOLD} {...LINE} />
    </g>
  );
}
