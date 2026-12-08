export default function LoansIllustration({ className = 'loans-illustration' }) {
  return (
    <div className={className} aria-hidden="true">
      <svg viewBox="0 0 180 145">
        <path d="M18 72h59v39H18z" fill="#176e8a" />
        <path d="M23 77h49v29H23z" fill="#e5f2f4" />
        <path d="m13 111 6 8h58l6-8z" fill="#b9c9d1" />
        <rect x="51" y="42" width="79" height="73" rx="8" fill="#e6913b" />
        <path d="M73 42V31a5 5 0 0 1 5-5h25a5 5 0 0 1 5 5v11" fill="none" stroke="#173b67" strokeWidth="6" />
        <path d="M51 74h79" fill="none" stroke="#fff3e5" strokeWidth="3" />
        <rect x="84" y="68" width="14" height="13" rx="3" fill="#fff" />
        <g className="loans-camera">
          <rect x="117" y="79" width="48" height="37" rx="7" fill="#168d75" />
          <path d="M126 79v-6h13l5 6" fill="#168d75" />
          <circle className="loans-camera-lens" cx="143" cy="98" r="11" fill="#e5f2f4" />
          <circle className="loans-camera-lens-center" cx="143" cy="98" r="6" fill="#176e8a" />
          <circle className="loans-camera-flash" cx="158" cy="87" r="2.5" fill="#ffcf70" />
        </g>
      </svg>
    </div>
  )
}
