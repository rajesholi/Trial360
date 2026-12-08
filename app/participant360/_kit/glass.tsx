'use client';
// Participant360 portal: the platform page look (public/trial360.html), shared by every portal screen.
// Liquid-glass cards with a bright rim and top glint, a floating glass header pill, a navy glass help card,
// soft orange and blue glows behind the page, cards rising in on load, numbers counting up.
// The rules live in one <style> block keyed on data attributes (same approach as app/platform/Dashboard.tsx), because
// pseudo-elements and keyframes cannot be written inline. Reduced motion shows the final state with no movement.
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';

const EASE = 'cubic-bezier(.2,.8,.2,1)';
const RIM_MASK = '-webkit-mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);-webkit-mask-composite:xor;mask:linear-gradient(#000 0 0) content-box exclude,linear-gradient(#000 0 0);';

export const GLASS_CSS = `
body{background:#FFFBF8}
@keyframes p360rise{from{opacity:0;transform:translateY(18px);filter:blur(4px)}to{opacity:1;transform:none;filter:blur(0)}}
@keyframes p360drift{0%{transform:translate3d(0,0,0) scale(1)}50%{transform:translate3d(3%,-4%,0) scale(1.06)}100%{transform:translate3d(-2%,3%,0) scale(.97)}}
[data-p360-glass]{position:relative;isolation:isolate;border-radius:22px;
  background:linear-gradient(150deg,rgba(255,255,255,.80) 0%,rgba(255,255,255,.56) 50%,rgba(255,255,255,.70) 100%);
  -webkit-backdrop-filter:blur(16px) saturate(1.7);backdrop-filter:blur(16px) saturate(1.7);
  box-shadow:inset 0 0 0 1px rgba(31,43,77,.08),inset 0 0 18px rgba(31,43,77,.04),inset 0 -6px 12px -8px rgba(31,43,77,.12),inset 0 2px 1px -1px #fff,0 18px 36px -24px rgba(31,43,77,.42),0 6px 14px -10px rgba(31,43,77,.12)}
[data-p360-glass]::after{content:'';position:absolute;inset:0;pointer-events:none;border-radius:inherit;padding:1.3px;z-index:2;
  background:linear-gradient(140deg,#fff 0%,rgba(255,255,255,.45) 24%,rgba(255,255,255,0) 50%,rgba(255,255,255,.2) 72%,rgba(255,255,255,.95) 100%);${RIM_MASK}}
[data-p360-glass]::before{content:'';position:absolute;left:8px;right:8px;top:3px;height:min(46%,90px);z-index:-1;pointer-events:none;
  border-radius:16px 16px 50% 50% / 16px 16px 100% 100%;background:linear-gradient(180deg,rgba(255,255,255,.7) 0%,rgba(255,255,255,.12) 60%,rgba(255,255,255,0) 100%)}
@supports not ((backdrop-filter:blur(1px)) or (-webkit-backdrop-filter:blur(1px))){[data-p360-glass]{background:rgba(255,255,255,.92)}}
[data-p360-lift]{transition:transform .3s ${EASE},box-shadow .3s ${EASE}}
[data-p360-lift]:hover{transform:translateY(-3px);box-shadow:inset 0 0 0 1px rgba(31,43,77,.08),inset 0 2px 1px -1px #fff,inset 0 -6px 12px -8px rgba(31,43,77,.12),0 26px 44px -24px rgba(31,43,77,.5),0 8px 18px -10px rgba(201,71,10,.2)}
[data-p360-lift]:hover [data-p360-go]{transform:translateX(3px)}
[data-p360-go]{transition:transform .2s ${EASE}}
[data-p360-navy]{position:relative;isolation:isolate;overflow:hidden;border-radius:22px;
  background:radial-gradient(60% 140% at 100% 100%,rgba(241,89,15,.30),transparent 60%),linear-gradient(120deg,#1C2748 0%,#25335E 100%);
  box-shadow:0 26px 54px -26px rgba(24,35,63,.6),0 8px 18px -10px rgba(24,35,63,.3),inset 0 1px 1px rgba(255,255,255,.35)}
[data-p360-navy]::after{content:'';position:absolute;inset:0;pointer-events:none;border-radius:inherit;padding:1.2px;
  background:linear-gradient(135deg,rgba(255,255,255,.55),rgba(255,255,255,.08) 35%,rgba(255,255,255,.03) 60%,rgba(255,255,255,.30) 85%,rgba(255,255,255,.5));${RIM_MASK}}
[data-p360-bar]{position:relative;border-radius:999px;box-shadow:0 0 0 1px rgba(31,43,77,.05),0 18px 40px -18px rgba(31,43,77,.32),0 3px 10px -4px rgba(31,43,77,.10)}
[data-p360-bar]::before{content:'';position:absolute;inset:0;z-index:0;pointer-events:none;border-radius:inherit;
  background:radial-gradient(120% 140% at 18% -40%,rgba(255,255,255,.55),rgba(255,255,255,0) 50%),linear-gradient(135deg,rgba(255,255,255,.62) 0%,rgba(255,255,255,.42) 48%,rgba(255,255,255,.56) 100%);
  -webkit-backdrop-filter:blur(10px) saturate(1.8);backdrop-filter:blur(10px) saturate(1.8);
  box-shadow:inset 0 1px 1px rgba(255,255,255,.95),inset 0 -1px 1px rgba(255,255,255,.45),inset 0 0 14px rgba(255,255,255,.22)}
[data-p360-bar]::after{content:'';position:absolute;inset:0;pointer-events:none;border-radius:inherit;padding:1.2px;
  background:linear-gradient(135deg,rgba(255,255,255,.95),rgba(255,255,255,.08) 40%,rgba(255,255,255,.08) 60%,rgba(255,255,255,.95));${RIM_MASK}}
[data-p360-bar]>*{position:relative;z-index:1}
@supports not ((backdrop-filter:blur(1px)) or (-webkit-backdrop-filter:blur(1px))){[data-p360-bar]::before{background:rgba(255,255,255,.94)}}
[data-p360-btn]{transition:transform .15s,filter .15s}
[data-p360-btn]:hover:not(:disabled){transform:translateY(-1px);filter:brightness(.94)}
[data-p360-rise]{animation:p360rise .7s ${EASE} both}
[data-p360-drift]{animation:p360drift 22s ease-in-out infinite alternate}
@media (prefers-reduced-motion:reduce){
  [data-p360-rise],[data-p360-drift]{animation:none!important}
  [data-p360-lift],[data-p360-go],[data-p360-btn]{transition:none!important}
  [data-p360-lift]:hover,[data-p360-btn]:hover{transform:none!important}
}
`;

/** The style block plus the soft colour glows fixed behind the page. Put it once at the top of each portal screen. */
export function GlassBackdrop() {
  return (
    <>
      <style>{GLASS_CSS}</style>
      {/* z-index -1: always behind the page content, whichever wrapper it sits in. */}
      <div aria-hidden="true" style={{ position: 'fixed', inset: 0, zIndex: -1, pointerEvents: 'none', overflow: 'hidden', background: '#FFFBF8' }}>
        <div data-p360-drift="" style={{ position: 'absolute', inset: '-10%',
          background: 'radial-gradient(760px 460px at 4% 2%, rgba(253,222,198,.95), transparent 70%),'
            + 'radial-gradient(620px 420px at 100% 40%, rgba(253,228,208,.75), transparent 70%),'
            + 'radial-gradient(520px 380px at 78% 18%, rgba(124,140,232,.20), transparent 70%),'
            + 'radial-gradient(560px 400px at 18% 78%, rgba(124,140,232,.18), transparent 70%),'
            + 'radial-gradient(520px 360px at 92% 96%, rgba(241,89,15,.13), transparent 70%)' }} />
      </div>
    </>
  );
}

/** Rise-in on load, staggered by index. */
export const rise = (i: number): CSSProperties => ({ animationDelay: `${Math.min(i, 10) * 70}ms` });

/** Eyebrow label: orange dash + uppercase navy text (design system 2). */
export function Eyebrow({ children, style }: { children: ReactNode; style?: CSSProperties }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '12px', fontSize: '13px', fontWeight: 800, letterSpacing: '.06em', textTransform: 'uppercase', color: '#1F2B4D', marginBottom: '10px', ...style }}>
      <span aria-hidden="true" style={{ width: '30px', height: '3px', borderRadius: '3px', background: '#F1590F', flex: 'none' }} />
      {children}
    </div>
  );
}

/** A number that counts up from 0 (with an optional % sign). Non-numbers ("-") show as they are. Screen readers get
 *  the final value straight away; reduced motion skips the count. */
export function CountUp({ value }: { value: string | number }) {
  const m = /^(\d+)(%?)$/.exec(String(value));
  const target = m ? Number(m[1]) : 0;
  const [n, setN] = useState(target);
  useEffect(() => {
    if (!m || target === 0 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) { setN(target); return; }
    let raf = 0; const t0 = performance.now(); const dur = 900;
    const step = (t: number) => {
      const p = Math.min(1, (t - t0) / dur);
      setN(Math.round(target * (1 - Math.pow(1 - p, 3))));
      if (p < 1) raf = requestAnimationFrame(step);
    };
    setN(0); raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target, m?.[2]]);
  if (!m) return <>{value}</>;
  return (
    <>
      <span aria-hidden="true">{n}{m[2]}</span>
      <span style={{ position: 'absolute', width: '1px', height: '1px', overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap' }}>{value}</span>
    </>
  );
}
