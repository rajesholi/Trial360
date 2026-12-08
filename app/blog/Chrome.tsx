// Part 38 (D8), restyled 2026-11: header, footer and shared styles of the public blog, in the public site's design
// (public/trialfinder360.html, /book-demo): floating liquid-glass header, warm glows, glass cards, dark band, wordmark footer.
// Glass rims, glints, hover and breakpoints need pseudo-elements and media queries, which inline styles cannot express, so
// (as on /book-demo) this public page uses one scoped stylesheet with plain .bl-* classes. No Tailwind.
/* eslint-disable @next/next/no-html-link-for-pages -- the home page and its #sections are static HTML (public/index.html) */
import Link from "next/link";
import { PROSE_CSS } from "@/lib/blog";
import { SiteHeader } from "./SiteHeader";
import { C, F, N, proseCss } from "./theme";

export { C, F, N };

const wrap: React.CSSProperties = { maxWidth: 1300, margin: "0 auto", padding: "0 40px" };

const GLASS_BG = "linear-gradient(150deg, rgba(255,255,255,.80) 0%, rgba(255,255,255,.56) 50%, rgba(255,255,255,.70) 100%)";
const GLASS_SHADOW = "inset 0 0 0 1px rgba(31,43,77,.08), inset 0 0 18px rgba(31,43,77,.04), inset 0 -6px 12px -8px rgba(31,43,77,.12), inset 0 2px 1px -1px #fff, 0 18px 36px -24px rgba(31,43,77,.42), 0 6px 14px -10px rgba(31,43,77,.12)";
const RIM = "linear-gradient(140deg, #fff 0%, rgba(255,255,255,.45) 24%, rgba(255,255,255,0) 50%, rgba(255,255,255,.2) 72%, rgba(255,255,255,.95) 100%)";
const MASK = "-webkit-mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);-webkit-mask-composite:xor;mask:linear-gradient(#000 0 0) content-box exclude,linear-gradient(#000 0 0);";

const SITE_CSS = `
.bl-root{min-height:100vh;display:flex;flex-direction:column;background:#fff;color:${N.navy};font-family:${F.display};font-size:16px;line-height:1.6;-webkit-font-smoothing:antialiased;overflow-x:clip;}
.bl-root *,.bl-root *::before,.bl-root *::after{box-sizing:border-box;}
.bl-root a{color:inherit;text-decoration:none;}
.bl-root h1,.bl-root h2,.bl-root h3,.bl-root p{margin:0;}
.bl-wrap{max-width:1300px;margin:0 auto;padding:0 40px;}

/* header */
.bl-header{position:sticky;top:0;z-index:50;padding:12px 0 0;margin-bottom:-80px;pointer-events:none;}
.bl-header-in{max-width:1440px;margin:0 auto;padding:0 20px;}
.bl-nav{pointer-events:auto;position:relative;display:flex;align-items:center;justify-content:space-between;gap:28px;height:68px;padding:0 14px 0 32px;border-radius:999px;
  box-shadow:0 0 0 1px rgba(31,43,77,.05),0 18px 40px -18px rgba(31,43,77,.32),0 3px 10px -4px rgba(31,43,77,.10);}
.bl-nav::before,.bl-nav-menu::before{content:'';position:absolute;inset:0;z-index:0;pointer-events:none;border-radius:inherit;
  background:radial-gradient(120% 140% at 18% -40%,rgba(255,255,255,.55),rgba(255,255,255,0) 50%),linear-gradient(135deg,rgba(255,255,255,.62) 0%,rgba(255,255,255,.42) 48%,rgba(255,255,255,.56) 100%);
  -webkit-backdrop-filter:blur(10px) saturate(1.8);backdrop-filter:blur(10px) saturate(1.8);
  box-shadow:inset 0 1px 1px rgba(255,255,255,.95),inset 0 -1px 1px rgba(255,255,255,.45),inset 0 0 14px rgba(255,255,255,.22);}
.bl-nav::after,.bl-nav-menu::after{content:'';position:absolute;inset:0;pointer-events:none;border-radius:inherit;padding:1.2px;
  background:linear-gradient(135deg,rgba(255,255,255,.95),rgba(255,255,255,.08) 40%,rgba(255,255,255,.08) 60%,rgba(255,255,255,.95));${MASK}}
.bl-nav>*{position:relative;z-index:1;}
.bl-logo{display:flex;align-items:center;gap:10px;flex:none;}
.bl-logo img{width:32px;height:auto;display:block;}
.bl-logo span{font-weight:700;font-size:21px;letter-spacing:-0.02em;color:${N.navy};white-space:nowrap;}
.bl-logo b{color:${N.brand};font-weight:700;}
.bl-nav-links{display:flex;align-items:center;gap:30px;margin-left:auto;}
.bl-nav-links>a,.bl-nav-drop>button{font:inherit;font-size:15px;font-weight:500;color:${N.navy};display:inline-flex;align-items:center;gap:6px;padding:8px 0;white-space:nowrap;background:none;border:0;cursor:pointer;}
.bl-nav-links>a:hover,.bl-nav-drop>button:hover,.bl-nav-links>a[aria-current]{color:${N.orange};}
.bl-nav-drop{position:relative;}
.bl-nav-drop svg{transition:transform .2s;}
.bl-nav-drop.open svg{transform:rotate(180deg);}
.bl-nav-menu{position:absolute;top:calc(100% + 18px);left:-22px;min-width:248px;padding:8px;border-radius:22px;isolation:isolate;box-shadow:0 24px 48px -20px rgba(31,43,77,.38);
  opacity:0;visibility:hidden;transform:translateY(-6px) scale(.98);transform-origin:top left;transition:opacity .18s,transform .18s,visibility 0s .18s;}
.bl-nav-drop.open .bl-nav-menu,.bl-nav-menu:focus-within{opacity:1;visibility:visible;transform:none;transition:opacity .22s,transform .32s cubic-bezier(.2,.9,.25,1.15),visibility 0s;}
.bl-nav-menu a{position:relative;z-index:1;display:block;padding:11px 16px;border-radius:14px;font-size:14.5px;font-weight:500;color:${N.navy};}
.bl-nav-menu a:hover{background:rgba(255,255,255,.7);color:${N.orange};}
.bl-nav-actions{display:flex;align-items:center;gap:10px;flex:none;}
.bl-pill{display:inline-flex;align-items:center;justify-content:center;height:46px;padding:0 24px;border-radius:999px;font:inherit;font-weight:600;font-size:15px;border:2px solid transparent;white-space:nowrap;cursor:pointer;transition:background .15s,transform .12s,color .15s;}
.bl-pill:hover{transform:translateY(-1px);}
.bl-pill.solid{background:${N.orange};color:#fff;box-shadow:0 10px 22px -12px rgba(201,71,10,.8);}
.bl-pill.solid:hover{background:${N.orangeDark};}
.bl-pill.line{background:#fff;color:${N.navy};border-color:${N.orange};}
.bl-pill.line:hover{background:${N.peach};}
.bl-pill.sm{height:40px;padding:0 20px;font-size:14px;}

/* warm hero with drifting colour blobs */
.bl-hero{position:relative;overflow:hidden;isolation:isolate;padding:132px 0 44px;
  background:radial-gradient(760px 460px at -4% -8%,rgba(253,222,198,.95),transparent 70%),radial-gradient(620px 420px at 104% 62%,rgba(253,228,208,.75),transparent 70%),
    radial-gradient(520px 360px at 60% 40%,rgba(255,240,229,.7),transparent 70%),linear-gradient(180deg,#FFF7F1 0%,#FFFFFF 100%);}
.bl-hero::before{content:'';position:absolute;z-index:-1;inset:0;pointer-events:none;
  background:radial-gradient(360px 220px at 14% 82%,rgba(241,89,15,.20),transparent 70%),radial-gradient(380px 240px at 52% 94%,rgba(124,140,232,.22),transparent 70%),
    radial-gradient(340px 220px at 88% 84%,rgba(241,89,15,.16),transparent 70%),radial-gradient(300px 200px at 40% 62%,rgba(124,140,232,.14),transparent 70%);
  animation:blBlob 16s ease-in-out infinite alternate;will-change:transform;}
/* hero photo (index): bleeds off the right edge and fades into the warm background */
.bl-hero.has-photo{display:flex;flex-direction:column;min-height:620px;padding-bottom:60px;}
.bl-hero.has-photo>.bl-wrap{position:relative;z-index:1;width:100%;}
.bl-hero-text{max-width:min(780px,56%);}
.bl-hero-photo{position:absolute;z-index:0;top:84px;right:0;bottom:0;width:52%;pointer-events:none;animation:blPhoto 1.1s cubic-bezier(.2,.8,.2,1) .15s both;
  -webkit-mask-image:linear-gradient(90deg,transparent 0,#000 34%),linear-gradient(180deg,#000 80%,transparent 100%);-webkit-mask-composite:source-in;
  mask-image:linear-gradient(90deg,transparent 0,#000 34%),linear-gradient(180deg,#000 80%,transparent 100%);mask-composite:intersect;}
.bl-hero-photo img{width:100%;height:100%;object-fit:cover;object-position:62% 30%;display:block;}
@keyframes blPhoto{from{opacity:0;transform:translateX(40px) scale(.98);}to{opacity:1;transform:none;}}
.bl-eyebrow{display:inline-flex;align-items:center;gap:12px;color:${N.navy};font-size:13px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;margin-bottom:16px;animation:blRise .7s cubic-bezier(.2,.8,.2,1) both;}
.bl-eyebrow::before{content:'';width:30px;height:3px;border-radius:3px;background:${N.brand};}
.bl-h1{font-weight:700;font-size:clamp(36px,4.4vw,60px);line-height:1.08;letter-spacing:-0.025em;color:${N.navy};max-width:820px;animation:blRise .8s cubic-bezier(.2,.8,.2,1) .12s both;}
.bl-h1 em{font-style:italic;color:${N.brand};padding-right:.06em;}
.bl-sub{font-size:18px;line-height:1.6;color:${N.inkSoft};max-width:620px;margin-top:22px;animation:blRise .8s cubic-bezier(.2,.8,.2,1) .26s both;}

/* soft glows behind the content below the hero */
.bl-zone{position:relative;isolation:isolate;display:flow-root;}
.bl-zone::before{content:'';position:absolute;z-index:-1;inset:0;pointer-events:none;
  background:radial-gradient(460px 300px at 8% 10%,rgba(241,89,15,.13),transparent 70%),radial-gradient(480px 320px at 94% 22%,rgba(124,140,232,.18),transparent 70%),
    radial-gradient(380px 300px at 4% 56%,rgba(124,140,232,.14),transparent 70%),radial-gradient(420px 320px at 96% 70%,rgba(241,89,15,.11),transparent 70%);
  animation:blBlob 18s ease-in-out infinite alternate;will-change:transform;}

/* liquid glass: clear tint, blur, bright rim, curved top glint */
.bl-glass{position:relative;isolation:isolate;background:${GLASS_BG};-webkit-backdrop-filter:blur(16px) saturate(1.7);backdrop-filter:blur(16px) saturate(1.7);box-shadow:${GLASS_SHADOW};}
.bl-glass::after{content:'';position:absolute;inset:0;pointer-events:none;border-radius:inherit;padding:1.3px;z-index:3;background:${RIM};${MASK}}
.bl-glass::before{content:'';position:absolute;left:8px;right:8px;top:3px;height:min(46%,90px);z-index:-1;pointer-events:none;
  border-radius:16px 16px 50% 50% / 16px 16px 100% 100%;background:linear-gradient(180deg,rgba(255,255,255,.7) 0%,rgba(255,255,255,.12) 60%,rgba(255,255,255,0) 100%);}

/* search and topic chips */
.bl-search{display:flex;align-items:center;gap:12px;margin-top:34px;padding:8px 8px 8px 22px;border-radius:24px;max-width:760px;animation:blRise .8s cubic-bezier(.2,.8,.2,1) .36s both;}
.bl-search>*{position:relative;z-index:1;}
.bl-search svg{flex:none;color:${N.faint};}
.bl-search:focus-within svg{color:${N.orange};}
.bl-search input{flex:1;min-width:0;border:none;outline:none;background:transparent;font:inherit;font-size:16.5px;color:${N.navy};padding:14px 0;}
.bl-search input::placeholder{color:${N.faint};}
.bl-search input::-webkit-search-cancel-button{cursor:pointer;}
.bl-count{flex:none;font-size:13.5px;font-weight:600;color:${N.inkSoft};padding:10px 16px;border-radius:16px;background:rgba(255,255,255,.7);box-shadow:inset 0 0 0 1px rgba(31,43,77,.08);}
.bl-search:focus-within{box-shadow:${GLASS_SHADOW},inset 0 0 0 2px ${N.orange};}
.bl-topics{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:18px;font-size:14px;animation:blRise .8s cubic-bezier(.2,.8,.2,1) .44s both;}
.bl-topics>span{font-weight:700;margin-right:4px;}
.bl-chip{border:0;border-radius:999px;padding:6px 15px;font:inherit;font-size:13.5px;font-weight:600;cursor:pointer;color:${N.navy};
  background:linear-gradient(150deg,rgba(255,237,224,.95),rgba(253,226,206,.7));-webkit-backdrop-filter:blur(10px) saturate(1.6);backdrop-filter:blur(10px) saturate(1.6);
  box-shadow:inset 0 0 0 1px rgba(201,71,10,.12),inset 0 2px 1px -1px #fff,inset 0 -3px 6px -4px rgba(31,43,77,.14),0 6px 14px -10px rgba(31,43,77,.35);transition:transform .2s,box-shadow .2s,color .2s,background .2s;}
.bl-chip:hover{transform:translateY(-2px);color:${N.orangeDark};box-shadow:inset 0 0 0 1px rgba(201,71,10,.35),inset 0 2px 1px -1px #fff,0 10px 18px -10px rgba(201,71,10,.35);}
.bl-chip[aria-pressed="true"]{background:${N.orange};color:#fff;box-shadow:inset 0 2px 1px -1px rgba(255,255,255,.5),0 10px 20px -12px rgba(201,71,10,.8);}
.bl-chip i{font-style:normal;opacity:.65;margin-left:4px;}

/* post cards */
.bl-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,340px),1fr));gap:28px;}
.bl-card{border-radius:24px;padding:10px;display:flex;flex-direction:column;overflow:hidden;transition:transform .35s cubic-bezier(.2,.8,.2,1),box-shadow .35s;animation:blRise .6s cubic-bezier(.2,.8,.2,1) both;}
.bl-card>*{position:relative;z-index:1;}
.bl-card .bl-sweep{position:absolute;inset:0;z-index:2;pointer-events:none;transform:translateX(-120%);
  background:linear-gradient(105deg,transparent 30%,rgba(255,255,255,.55) 48%,transparent 66%);transition:transform .8s cubic-bezier(.2,.8,.2,1);}
.bl-card:hover{transform:translateY(-5px);box-shadow:${GLASS_SHADOW.replace("0 18px 36px -24px rgba(31,43,77,.42)", "0 28px 48px -26px rgba(31,43,77,.5)")};}
.bl-card:hover .bl-sweep{transform:translateX(120%);}
.bl-cover{display:block;aspect-ratio:16 / 9;border-radius:16px;overflow:hidden;background:${N.lineSoft};}
.bl-cover img{width:100%;height:100%;object-fit:cover;display:block;transition:transform .5s cubic-bezier(.2,.8,.2,1);}
.bl-card:hover .bl-cover img{transform:scale(1.04);}
.bl-art{width:100%;height:100%;display:flex;align-items:flex-end;padding:18px 20px;color:#fff;font-weight:700;font-size:26px;line-height:1.1;letter-spacing:-0.02em;text-shadow:0 1px 12px rgba(0,0,0,.2);}
.bl-card-body{padding:18px 14px 12px;display:flex;flex-direction:column;flex:1;}
.bl-tags{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px;}
.bl-tag{border:0;font:inherit;font-size:11.5px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:${N.blue};background:rgba(42,74,134,.09);border-radius:999px;padding:4px 10px;cursor:pointer;transition:background .15s,color .15s;}
.bl-tag:hover{background:${N.peach};color:${N.orangeDark};}
.bl-card h3{font-weight:700;font-size:21px;line-height:1.28;letter-spacing:-0.015em;color:${N.navy};margin-bottom:8px;}
.bl-card h3 a{display:block;}
.bl-card h3 a:hover{color:${N.orange};}
.bl-card p.bl-sum{font-size:15px;line-height:1.6;color:${N.inkSoft};margin-bottom:16px;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;}
.bl-card-foot{margin-top:auto;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;padding-top:4px;}
.bl-meta{flex:1 1 150px;font-size:13px;color:${N.faint};text-align:right;}
.bl-card:hover .bl-pill.line{background:${N.orange};color:#fff;}

/* featured (newest) post: one wide card */
.bl-card.feature{flex-direction:row;align-items:stretch;gap:8px;margin-bottom:28px;}
.bl-card.feature .bl-cover{flex:1.25;aspect-ratio:auto;min-height:340px;}
.bl-card.feature .bl-card-body{flex:1;padding:26px 28px 22px;}
.bl-card.feature h3{font-size:clamp(26px,2.6vw,34px);line-height:1.15;margin-bottom:12px;}
.bl-card.feature p.bl-sum{font-size:16.5px;-webkit-line-clamp:5;}
.bl-new{display:inline-flex;align-items:center;gap:8px;font-size:12.5px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:${N.green};margin-bottom:14px;}
.bl-new::before{content:'';width:8px;height:8px;border-radius:50%;background:#22A562;box-shadow:0 0 0 4px rgba(34,165,98,.18);}

.bl-state{border-radius:24px;padding:48px 32px;text-align:center;}
.bl-state>*{position:relative;z-index:1;}
.bl-state h3{font-weight:700;font-size:24px;color:${N.navy};margin-bottom:8px;}
.bl-state p{color:${N.inkSoft};max-width:520px;margin:0 auto;}
.bl-link{color:${N.orange};font-weight:600;background:none;border:0;font:inherit;cursor:pointer;text-decoration:underline;text-underline-offset:3px;}

/* dark band */
.bl-band{position:relative;overflow:hidden;color:#fff;background:radial-gradient(60% 140% at 100% 100%,rgba(241,89,15,.32),transparent 60%),linear-gradient(120deg,#1C2748 0%,#25335E 100%);
  background-size:160% 160%,100% 100%;animation:blGlow 9s ease-in-out infinite alternate;}
.bl-band .bl-wrap{display:flex;align-items:center;justify-content:space-between;gap:28px;padding-top:40px;padding-bottom:40px;}
.bl-band h2{color:#fff;font-weight:700;font-size:clamp(22px,2.4vw,30px);line-height:1.2;letter-spacing:-0.02em;}
.bl-band p{color:#D3D8E6;margin-top:6px;}
.bl-ghost{display:inline-flex;align-items:center;height:50px;padding:0 26px;border-radius:999px;border:2px solid rgba(255,255,255,.6);color:#fff;font-weight:600;flex:none;transition:background .2s,transform .2s;}
.bl-ghost:hover{background:rgba(255,255,255,.18);transform:translateY(-2px);}

/* footer */
.bl-foot{padding-top:48px;}
.bl-foot-grid{display:grid;grid-template-columns:1.4fr repeat(3,1fr);}
.bl-foot-grid>div{padding:4px 28px;}
.bl-foot-grid>div+div{border-left:1px solid ${N.line};}
.bl-foot-grid>div:first-child{padding-left:0;}
.bl-foot-brand .bl-logo img{width:26px;}
.bl-foot-brand .bl-logo span{font-size:17px;}
.bl-foot-brand p{font-size:15px;color:${N.inkSoft};margin-top:14px;max-width:260px;line-height:1.55;}
.bl-foot-col h5{font-size:16px;font-weight:700;color:${N.navy};margin:0 0 12px;}
.bl-foot-col a{display:block;font-size:15.5px;color:${N.inkSoft};line-height:1.6;padding:3px 0;}
.bl-foot-col a:hover{color:${N.orange};}
.bl-foot-mark{margin-top:56px;overflow:hidden;background:radial-gradient(ellipse 50% 90% at 85% 0%,rgba(241,89,15,.22),transparent 70%),linear-gradient(120deg,#1C2748 0%,#25335E 100%);}
.bl-foot-mark .bl-wrap{padding-top:clamp(28px,4vw,56px);padding-bottom:clamp(24px,3vw,44px);}
.bl-foot-word{display:flex;align-items:center;justify-content:center;font-weight:700;color:#fff;white-space:nowrap;font-size:min(200px,calc((100vw - 80px) / 5.95));line-height:.9;letter-spacing:-0.04em;}
.bl-foot-word img{height:.8em;width:auto;margin-right:.14em;flex:none;}
.bl-foot-word b{color:${N.brand};}
.bl-foot-rule{height:1px;margin-top:clamp(20px,2.6vw,36px);background:rgba(255,255,255,.22);}
.bl-foot-copy{padding-top:16px;font-size:13px;color:#C3CCE0;text-align:center;}

@keyframes blRise{from{opacity:0;transform:translateY(22px);filter:blur(4px);}to{opacity:1;transform:none;filter:blur(0);}}
@keyframes blBlob{0%{transform:translate3d(0,0,0) scale(1);}50%{transform:translate3d(3%,-4%,0) scale(1.06);}100%{transform:translate3d(-2%,3%,0) scale(.97);}}
@keyframes blGlow{0%{background-position:100% 100%,0 0;}100%{background-position:60% 40%,0 0;}}

@media (max-width:1240px){.bl-nav-links{gap:20px;}}
@media (max-width:1100px){.bl-nav-actions .line{display:none;}}
@media (max-width:960px){
  .bl-hero.has-photo{min-height:0;}
  .bl-hero-text{max-width:none;}
  .bl-hero-photo{position:relative;top:auto;bottom:auto;width:auto;order:2;margin:28px 40px 0;aspect-ratio:976 / 550;border-radius:24px;overflow:hidden;
    -webkit-mask-image:none;mask-image:none;box-shadow:0 24px 44px -28px rgba(31,43,77,.55);}
  .bl-nav-links{display:none;}
  .bl-card.feature{flex-direction:column;}
  .bl-card.feature .bl-cover{flex:none;aspect-ratio:16 / 9;min-height:0;}
  .bl-card.feature .bl-card-body{padding:18px 14px 12px;}
  .bl-band .bl-wrap{flex-direction:column;align-items:flex-start;}
}
@media (max-width:640px){
  .bl-wrap{padding:0 16px;}
  .bl-header{padding-top:8px;margin-bottom:-72px;}
  .bl-header-in{padding:0 10px;}
  .bl-nav{height:60px;padding:0 8px 0 18px;gap:12px;}
  .bl-nav .bl-pill{height:42px;padding:0 18px;font-size:14px;}
  .bl-logo span{font-size:18px;}
  .bl-hero{padding:108px 0 32px;}
  .bl-hero-photo{margin:22px 16px 0;border-radius:20px;}
  .bl-sub{font-size:16px;}
  .bl-search{padding-left:16px;border-radius:20px;}
  .bl-count{display:none;}
  .bl-foot-grid{grid-template-columns:1fr 1fr;row-gap:24px;}
  .bl-foot-grid>div{padding:0 12px;}
  .bl-foot-grid>div:first-child{grid-column:1 / -1;padding:0;}
  .bl-foot-grid>div:nth-child(2),.bl-foot-grid>div:nth-child(4){border-left:0;padding-left:0;}
  .bl-foot-word{font-size:calc((100vw - 32px) / 5.95);}
}
@media (max-width:520px){.bl-nav-actions .solid{display:none;}}
@media (prefers-reduced-motion:reduce){.bl-root *,.bl-root *::before{animation:none !important;transition:none !important;}}
`;

export function BlogChrome({ children, band }: { children: React.ReactNode; band?: { title: string; text: string } }) {
  // Markdown output has no style attributes, so post bodies use one scoped stylesheet keyed on [data-prose].
  const prose = proseCss(PROSE_CSS);
  const b = band ?? { title: "Do you run clinical trials?", text: "Trial360 OS gives sponsors, CROs and sites one validated place for trial files, site work, start-up and signatures." };
  return (
    <div className="bl-root">
      <style>{SITE_CSS + prose}</style>
      <SiteHeader />
      <main style={{ flex: 1 }}>{children}</main>

      <section className="bl-band">
        <div className="bl-wrap">
          <div>
            <h2>{b.title}</h2>
            <p>{b.text}</p>
          </div>
          <a href="/trial360.html" className="bl-ghost">See the platform</a>
        </div>
      </section>

      <footer className="bl-foot">
        <div className="bl-wrap">
          <div className="bl-foot-grid">
            <div className="bl-foot-brand">
              <a href="/" className="bl-logo">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/images/home/logo-mark.png" width={157} height={139} alt="" />
                <span>Trial360 <b>OS</b></span>
              </a>
              <p>The operating system for clinical trial operations, from feasibility to database lock.</p>
            </div>
            <div className="bl-foot-col">
              <h5>Platform</h5>
              <a href="/trial360.html">Overview</a>
              <a href="/index.html#lifecycle">Lifecycle</a>
              <a href="/index.html#compliance">Security</a>
              <a href="/index.html#mission">Our mission</a>
            </div>
            <div className="bl-foot-col">
              <h5>Read &amp; find</h5>
              <Link href="/blog">Blog</Link>
              <a href="/trialfinder360.html">Find a Clinical Trial</a>
              <Link href="/trials">Trials by condition</Link>
            </div>
            <div className="bl-foot-col">
              <h5>Company</h5>
              <a href="/contact.html">Talk to sales</a>
              <a href="/trust">Trust Center</a>
              <Link href="/blog/write">Author sign-in</Link>
            </div>
          </div>
        </div>
        <div className="bl-foot-mark">
          <div className="bl-wrap">
            <div className="bl-foot-word" aria-hidden="true">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/images/home/logo-mark-light.png" width={157} height={139} alt="" loading="lazy" />Trial360&nbsp;<b>OS</b>
            </div>
            <div className="bl-foot-rule" />
            <p className="bl-foot-copy">&copy; {new Date().getUTCFullYear()} Trial360 OS. All rights reserved.</p>
          </div>
        </div>
      </footer>
    </div>
  );
}

export { wrap };
