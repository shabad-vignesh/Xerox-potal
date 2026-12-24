// The paper, clock, printer and folder share the same perspective and soft edges.
const paints = {
  paper: ['#ffffff', '#e9effa'],
  ivory: ['#fff', '#fff5de'],
  amber: ['#ffda6b', '#ffad23', '#fb8b14'],
  gold: ['#fff9dc', '#ffdc7d'],
  blue: ['#88baff', '#487fff', '#2856dc'],
  side: ['#376cf5', '#1742c1'],
  top: ['#b6d5ff', '#659dff'],
  mint: ['#a4f7db', '#57dfa9', '#24bb8b'],
  teal: ['#55dfb4', '#09b184', '#00936c'],
  white: ['#fff', '#cefff0']
}
function Surfaces({prefix}) {
  return <defs>
    {Object.entries(paints).map(([name,colors]) =>
      <linearGradient key={name} id={prefix+name} x1="20%" x2="67%" y1="0" y2="100%">
        {colors.map((color,i)=><stop key={color} offset={i/(colors.length-1)} stopColor={color}/>)}
      </linearGradient>
    )}
    <filter id={prefix+'blur'} x="-80%" y="-80%" width="260%" height="260%">
      <feGaussianBlur stdDeviation="4"/>
    </filter>
  </defs>
}

export default function StatusArt({type}) {
  const paint = key => 'url(#' + type + key + ')'
  return <svg className="status-art" viewBox="0 0 156 120" aria-hidden="true" fill="none" strokeLinejoin="round" strokeLinecap="round">
    <Surfaces prefix={type}/>
    {type === 'pending' && <>
      <ellipse cx="80" cy="101" rx="47" ry="5" fill="#cf840d" opacity=".22" filter={paint('blur')}/>
      <g transform="rotate(-12 70 58)">
        <rect x="42" y="20" width="61" height="78" rx="7" fill="#ffc146" transform="rotate(-5 72 59)"/>
        <rect x="42" y="17" width="61" height="78" rx="7" fill={paint('gold')} stroke="#ffcc66"/>
        <path d="M56 14h36l16 17v56q0 6-6 6H56q-6 0-6-6V20q0-6 6-6Z" fill={paint('ivory')} stroke="#efc768" strokeWidth=".85"/>
        <path d="M92 14v12q0 6 6 6h10" fill="#ffdf90"/>
        <path d="M61 34h17" stroke="#ffb634" strokeWidth="5"/>
        <path d="M61 46h33M61 54h30M61 62h19" stroke="#ffda84" strokeWidth="3.8"/>
      </g>
      <circle cx="98" cy="80" r="26" fill="#e18d00" opacity=".32" filter={paint('blur')}/>
      <circle cx="100" cy="78" r="26.8" fill="#ed8719"/>
      <circle cx="101" cy="75.8" r="26.8" fill={paint('amber')} stroke="#ffbf34"/>
      <circle cx="101" cy="75.8" r="21.8" fill={paint('ivory')} stroke="#ff9d18" strokeWidth="1.2"/>
      <path d="M101 61.8v14l9 5" stroke="#f6940a" strokeWidth="4"/>
      <circle cx="101" cy="76" r="2.8" fill="#f6940a"/>
    </>}
    {type === 'printing' && <>
      <ellipse cx="79" cy="97" rx="49" ry="6" fill="#1748b7" opacity=".22" filter={paint('blur')}/>
      <g transform="rotate(-7 80 60)">
        <path d="m49 31 64 2 6 13-76-2Z" fill="#284cbe"/>
        <rect x="56" y="12" width="53" height="48" rx="4" fill="#94b6ef"/>
        <rect x="54" y="10" width="53" height="49" rx="4" fill={paint('paper')} stroke="#b8d2ff" strokeWidth=".8"/>
        <path d="M63 20h19M63 27h31M63 34h31" strokeWidth="3.6" stroke="#a3c1fa"/>
        <path d="M32 47 47 35q3-2 8-2h1v6h53v-6h4q4 0 7 4l7 11-6 18H37Z" fill={paint('top')} stroke="#73a8ff"/>
        <path d="M53 38h58" stroke="#366bea" strokeWidth="3"/>
        <path d="M109 47h17q3 2 3 7v23q0 6-5 9l-10 6H93Z" fill={paint('side')}/>
        <rect x="29" y="45" width="91" height="47" rx="10" fill={paint('blue')} stroke="#437bfd"/>
        <path d="M32 49q3-4 9-4h67q6 0 9 4" stroke="#bfdcff" opacity=".65" strokeWidth="1.4"/>
        <rect x="39" y="53" width="16" height="6" rx="3" fill="#2859cc"/>
        <circle cx="105" cy="56" r="3.5" fill="#9cf6dc"/>
        <rect x="41" y="68" width="67" height="20" rx="4.8" fill="#1c49b9" stroke="#639bff"/>
        <rect x="46" y="72" width="57" height="7" rx="2.4" fill="#123487"/>
        <path d="M49 76h51q1 16-8 27-2 2-5 2H40q-3 0-1-3 10-12 10-26Z" fill="#bcd4fb"/>
        <path d="M49 76h51q-1 14-10 25-2 2-5 2H39q-3 0-1-3 10-11 11-24Z" fill={paint('paper')}/>
        <path d="M58 84h31M55 90h30M52 96h19" stroke="#a1bffe" strokeWidth="3.1"/>
      </g>
    </>}
    {type === 'completed' && <>
      <ellipse cx="80" cy="99" rx="47" ry="6" fill="#069568" opacity=".23" filter={paint('blur')}/>
      <g transform="rotate(-9 78 60)">
        <path d="M32 37q0-8 8-8h21q4 0 7 4l5 6h39q8 0 8 8v40q0 8-8 8H40q-8 0-8-8Z" fill={paint('teal')} stroke="#24bb8f"/>
        <rect x="52" y="19" width="60" height="60" rx="5" fill="#affeeb" transform="rotate(14 82 49)"/>
        <rect x="47" y="19" width="61" height="59" rx="5" fill={paint('white')} stroke="#94e7cb" transform="rotate(6 78 48)"/>
        <path d="m60 28 26 3m-27 5 36 4" stroke="#90decb" strokeWidth="3.8"/>
        <path d="M32 87q2-13 5-32 1-8 9-8h75q7 0 6 8l-6 33q-1 7-9 7H40q-8 0-8-8Z" fill={paint('mint')} stroke="#38c99a"/>
        <path d="M38 55q1-7 9-7h73q4 0 5 2" stroke="#d4fff1" strokeWidth="1.8"/>
      </g>
      <circle cx="101" cy="79" r="26" fill="#066854" opacity=".35" filter={paint('blur')}/>
      <circle cx="105" cy="79" r="25.5" fill="#049870"/>
      <circle cx="105" cy="77" r="25.5" fill={paint('teal')} stroke="#d7fff3" strokeWidth="2"/>
      <path d="m93 77 8 8 16-17" stroke="#fff" strokeWidth="6.2"/>
    </>}
  </svg>
}
