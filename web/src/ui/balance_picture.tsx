// The picture on top of the release note "Perfekt ausbalanciert" (Henrik,
// 2026-12-18): our own drawing, a wooden hand with the grid on one finger.
import { L } from "../i18n";
import * as Config from "../sim/config";

const INK = Config.C_INK;
const WOOD = "#d9a866";
const EDGE = "#a8763e";

export function BalancePicture() {
  const blades = [0, 1, 2].map((k) => {
    const a = -Math.PI / 2 + (k * Math.PI * 2) / 3;
    return <line key={k} x1={118} y1={44} x2={118 + Math.cos(a) * 26} y2={44 + Math.sin(a) * 26} stroke={Config.C_WIND} stroke-width={6} stroke-linecap="round" />;
  });
  return (
    <figure class="news-picture">
      <svg viewBox="0 0 400 230" role="img" aria-label={L("Eine Holzhand balanciert Windrad und Speicher auf einem Finger", "A wooden hand balances a wind turbine and a storage unit on one finger")}>
        <rect width={400} height={230} rx={10} fill="#4a5a78" />
        <circle cx={200} cy={96} r={84} fill={Config.C_SOLAR} opacity={0.16} />
        <circle cx={200} cy={96} r={54} fill={Config.C_SOLAR} opacity={0.22} />
        {/* the beam with the two sides */}
        <rect x={76} y={98} width={248} height={9} rx={4.5} fill={INK} />
        <line x1={118} y1={44} x2={118} y2={98} stroke="#f4ead2" stroke-width={5} />
        {blades}
        <circle cx={118} cy={44} r={5} fill="#f4ead2" />
        <rect x={274} y={42} width={16} height={8} rx={2} fill="#f4ead2" />
        <rect x={262} y={48} width={40} height={50} rx={6} fill="#f4ead2" />
        <rect x={268} y={70} width={28} height={22} rx={3} fill={Config.C_STORAGE} />
        {/* The hand, one outline: index finger up, the other three curled in,
            the thumb laid over them, a sleeve at the wrist. */}
        <g stroke={EDGE} stroke-width={2.5} stroke-linejoin="round" stroke-linecap="round">
          <path
            fill={WOOD}
            d="M180 222 C180 208 168 200 167 184 C166 172 174 166 184 160 C188 157 189 152 189 146 L190 118 C190 104 210 104 210 118 L211 147 C214 139 228 139 230 149 C234 143 246 145 247 155 C252 151 261 155 261 165 L261 184 C261 200 248 208 246 222 Z"
          />
          <path fill="none" d="M211 147 L211 166 M230 149 L231 180 M247 155 L247 181 M194 133 Q200 136 206 133" />
          <path fill="none" d="M231 178 Q239 188 247 179 Q254 187 261 178" />
          <path fill={WOOD} d="M168 190 C170 176 182 170 192 174 C204 178 214 176 224 173 C235 170 240 183 230 188 C218 195 206 197 196 198" />
          <path fill="#ecc78f" stroke-width={1.5} d="M221 176 C229 172 235 178 229 183 C225 185 221 184 220 181 Z" />
        </g>
        <path d="M170 214 H256 L262 230 H164 Z" fill={Config.C_WIND} />
        <rect x={166} y={209} width={94} height={11} rx={5.5} fill="#f4ead2" />
      </svg>
      <figcaption>{L("„Perfekt ausbalanciert, wie alles sein sollte.“", "“Perfectly balanced, as all things should be.”")}</figcaption>
    </figure>
  );
}
