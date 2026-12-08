'use client';
// Site360 public page, in the public site's design (docs/design-system.md): the sister of the TMF360 page
// (public/landing.html). Floating liquid-glass header, warm hero with the site-operations illustration, liquid-glass cards over soft
// colour glows, navy glass closing card, wordmark footer.
// Glass rims, glints, hover, breakpoints and motion need pseudo-elements, media queries and keyframes, which inline
// styles cannot express, so (as on /blog and /book-demo) this public page uses one scoped stylesheet with .s3-* classes.
// No Tailwind. Claims stay true: the AI Copilot is shown as in development (Site Coordinator Agent plan, deferred).
/* eslint-disable @next/next/no-html-link-for-pages -- the homepage, platform and TMF360 pages are static HTML */
/* eslint-disable @next/next/no-img-element */
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  ShieldCheck, AlertTriangle, ClipboardCheck, Search, TrendingUp, Users, Lock,
  FolderOpen, Briefcase, FileText, User, Building2, Home, LayoutGrid, Download, Sparkles, ToggleRight, ArrowRight, Check,
  Pill, Laptop, UserRound, NotebookPen, ShieldAlert, FolderCheck, MonitorCheck,
} from 'lucide-react';

const N = { navy: '#1F2B4D', inkSoft: '#4A5370', faint: '#5F6784', brand: '#F1590F', orange: '#C9470A', peach: '#FDF3EC' };
const MASK = '-webkit-mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);-webkit-mask-composite:xor;mask:linear-gradient(#000 0 0) content-box exclude,linear-gradient(#000 0 0);';

const CSS = `
.s3{min-height:100vh;background:#fff;color:${N.navy};font-family:'Reddit Sans',system-ui,-apple-system,'Segoe UI',sans-serif;font-size:16px;line-height:1.6;-webkit-font-smoothing:antialiased;overflow-x:clip;letter-spacing:-0.008em;}
.s3 *,.s3 *::before,.s3 *::after{box-sizing:border-box;}
.s3 a{color:inherit;text-decoration:none;}
.s3 h1,.s3 h2,.s3 h3,.s3 h5,.s3 p,.s3 ul{margin:0;padding:0;}
.s3 h1,.s3 h2,.s3 h3,.s3 h5{font-weight:700;color:${N.navy};letter-spacing:-0.03em;text-wrap:balance;}
.s3 :focus-visible{outline:2px solid ${N.navy};outline-offset:3px;border-radius:4px;}
.s3-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;}
.s3-wrap{max-width:1300px;margin:0 auto;padding:0 40px;}
.s3-eyebrow{display:flex;align-items:center;gap:12px;font-size:13px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:${N.navy};margin-bottom:14px;}
.s3-eyebrow::before{content:'';width:30px;height:3px;border-radius:3px;background:${N.brand};flex:none;}
.s3-soon{font-size:11px;font-weight:800;letter-spacing:.05em;color:#2349A8;background:#EAF0FD;border-radius:999px;padding:3px 10px;}
.s3-btn{display:inline-flex;align-items:center;justify-content:center;gap:10px;height:54px;padding:0 30px;border-radius:999px;font-weight:600;font-size:16.5px;border:2px solid transparent;white-space:nowrap;transition:background .15s,border-color .15s,transform .15s;}
.s3-btn:hover{transform:translateY(-1px);}
.s3-btn svg{transition:transform .2s;}
.s3-btn:hover svg{transform:translateX(3px);}
.s3-btn.primary{background:linear-gradient(180deg,#E2652B 0%,#C9480F 100%);color:#fff;box-shadow:0 10px 22px -12px rgba(201,71,10,.8);}
.s3-btn.primary:hover{background:linear-gradient(180deg,#D3571F 0%,#B23E0B 100%);}
.s3-btn.outline{background:rgba(255,255,255,.7);color:${N.navy};border-color:#CBD0DB;}
.s3-btn.outline:hover{border-color:${N.navy};background:#fff;}

/* header: floating liquid-glass bar */
.s3-header{position:sticky;top:0;z-index:50;padding:12px 0 0;margin-bottom:-80px;pointer-events:none;}
.s3-header .s3-wrap{max-width:1440px;padding:0 20px;}
.s3-nav{pointer-events:auto;position:relative;display:flex;align-items:center;justify-content:space-between;gap:28px;height:68px;padding:0 14px 0 32px;border-radius:999px;
  box-shadow:0 0 0 1px rgba(31,43,77,.05),0 18px 40px -18px rgba(31,43,77,.32),0 3px 10px -4px rgba(31,43,77,.10);}
.s3-nav::before{content:'';position:absolute;inset:0;z-index:0;pointer-events:none;border-radius:inherit;
  background:radial-gradient(120% 140% at 18% -40%,rgba(255,255,255,.55),rgba(255,255,255,0) 50%),linear-gradient(135deg,rgba(255,255,255,.62) 0%,rgba(255,255,255,.42) 48%,rgba(255,255,255,.56) 100%);
  -webkit-backdrop-filter:blur(10px) saturate(1.8);backdrop-filter:blur(10px) saturate(1.8);
  box-shadow:inset 0 1px 1px rgba(255,255,255,.95),inset 0 -1px 1px rgba(255,255,255,.45),inset 0 0 14px rgba(255,255,255,.22);}
.s3-nav::after{content:'';position:absolute;inset:0;pointer-events:none;border-radius:inherit;padding:1.2px;
  background:linear-gradient(135deg,rgba(255,255,255,.95),rgba(255,255,255,.08) 40%,rgba(255,255,255,.08) 60%,rgba(255,255,255,.95));${MASK}}
.s3-nav>*{position:relative;z-index:1;}
.s3-logo{display:flex;align-items:center;gap:10px;flex:none;}
.s3-logo img{width:32px;height:auto;display:block;}
.s3-logo span{font-weight:700;font-size:21px;letter-spacing:-0.02em;color:${N.navy};white-space:nowrap;}
.s3-logo b{color:${N.brand};font-weight:700;}
.s3-links{display:flex;align-items:center;gap:32px;margin:0 auto;}
.s3-links a{font-size:15px;font-weight:600;color:${N.navy};padding:8px 0;white-space:nowrap;}
.s3-links a:hover{color:${N.orange};}
.s3-actions{display:flex;align-items:center;gap:10px;flex:none;}
.s3-pill{display:inline-flex;align-items:center;justify-content:center;height:46px;padding:0 24px;border-radius:999px;font-weight:600;font-size:15px;border:2px solid transparent;white-space:nowrap;transition:background .15s,transform .12s;}
.s3-pill:hover{transform:translateY(-1px);}
.s3-pill.solid{background:${N.orange};color:#fff;box-shadow:0 10px 22px -12px rgba(201,71,10,.8);}
.s3-pill.solid:hover{background:#9A3412;}
.s3-pill.line{background:#fff;color:${N.navy};border-color:${N.orange};}
.s3-pill.line:hover{background:${N.peach};}

/* hero: warm background; text centred (as on the homepage, owner 2026-12-05), illustration centred below it */
.s3-hero{position:relative;overflow:hidden;isolation:isolate;padding:156px 0 48px;
  background:radial-gradient(760px 460px at -4% -8%,rgba(253,222,198,.95),transparent 70%),radial-gradient(620px 420px at 104% 62%,rgba(253,228,208,.75),transparent 70%),
    radial-gradient(520px 360px at 60% 40%,rgba(255,240,229,.7),transparent 70%),linear-gradient(180deg,#FFF7F1 0%,#FFFFFF 100%);}
.s3-hero::before{content:'';position:absolute;z-index:-1;inset:0;pointer-events:none;
  background:radial-gradient(360px 220px at 14% 86%,rgba(241,89,15,.14),transparent 70%),radial-gradient(380px 240px at 46% 96%,rgba(124,140,232,.18),transparent 70%);
  animation:s3Blob 16s ease-in-out infinite alternate;}
.s3-hero .s3-hero-in{display:flex;flex-direction:column;align-items:center;}
.s3-hero-in>div:first-child{position:relative;z-index:2;max-width:860px;margin:0 auto;text-align:center;}
.s3-hero h1{font-size:clamp(36px,4.3vw,62px);line-height:1.06;letter-spacing:-0.035em;font-weight:760;}
.s3-line{display:block;}
.s3-line+.s3-line{color:${N.orange};}
.s3-ch{visibility:hidden;}
.s3-ch.on{visibility:visible;}
.s3-caret{position:relative;display:inline-block;width:0;height:1em;vertical-align:top;}
.s3-caret::after{content:'';position:absolute;left:2px;top:.1em;width:3px;height:.9em;border-radius:2px;background:${N.brand};animation:s3Caret 1s steps(1) infinite;}
.s3-caret.done{opacity:0;transition:opacity .6s ease;}
.s3-hero .s3-lead{font-size:19px;line-height:1.6;color:${N.inkSoft};margin:24px auto 0;max-width:640px;}
.s3-ctas{display:flex;gap:16px;margin-top:34px;flex-wrap:wrap;justify-content:center;}
.s3-hero .s3-standards{display:flex;align-items:center;flex-wrap:wrap;justify-content:center;row-gap:10px;margin-top:30px;font-size:14.5px;font-weight:500;color:${N.navy};}
.s3-standards>span{display:inline-flex;align-items:center;gap:10px;padding:0 16px;border-left:1px solid #B9BFCC;white-space:nowrap;}
.s3-standards>span:first-child{border-left:0;padding-left:0;}
.s3-tick{width:26px;height:26px;border-radius:7px;background:${N.peach};color:${N.navy};display:inline-flex;align-items:center;justify-content:center;flex:none;box-shadow:inset 0 0 0 1px rgba(241,89,15,.16);}
.s3-motion .s3-lead{animation:s3Rise .8s cubic-bezier(.2,.8,.2,1) .24s both;}
.s3-motion .s3-ctas{animation:s3Rise .8s cubic-bezier(.2,.8,.2,1) .34s both;}
.s3-motion .s3-standards{animation:s3Rise .8s cubic-bezier(.2,.8,.2,1) .44s both;}

/* hero illustration (isometric site scenes) with true-to-product labels laid over it */
.s3-art{position:relative;width:100%;max-width:1180px;margin:30px auto 0;}
.s3-art img{display:block;width:100%;height:auto;
  -webkit-mask-image:linear-gradient(90deg,transparent 0,#000 8%,#000 92%,transparent 100%),linear-gradient(0deg,transparent 0,#000 14%,#000 94%,transparent 100%);-webkit-mask-composite:source-in;
  mask-image:linear-gradient(90deg,transparent 0,#000 8%,#000 92%,transparent 100%),linear-gradient(0deg,transparent 0,#000 14%,#000 94%,transparent 100%);mask-composite:intersect;}
.s3-pin{position:absolute;transform:translate(-50%,-100%);display:inline-flex;align-items:center;gap:8px;padding:7px 13px 7px 9px;border-radius:12px;white-space:nowrap;
  font-size:clamp(11px,.9vw,14px);font-weight:600;line-height:1.2;color:${N.navy};background:rgba(255,255,255,.92);
  box-shadow:0 0 0 1px rgba(31,43,77,.07),0 10px 22px -12px rgba(31,43,77,.35);}
.s3-pin svg{color:${N.navy};flex:none;}
.s3-motion .s3-art img{animation:s3Rise 1s cubic-bezier(.2,.8,.2,1) .2s both;}
/* motion (off for prefers-reduced-motion): the scene floats, labels bob out of step, rings pulse from the connection dots */
.s3-motion .s3-art{animation:s3Float 9s ease-in-out 1.6s infinite;}
.s3-motion .s3-pin{animation:s3Pin .6s cubic-bezier(.2,.8,.2,1) both,s3Bob 5s ease-in-out infinite;}
.s3-flow{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;overflow:visible;}
.s3-spark{fill:${N.brand};stroke:#fff;stroke-width:3;filter:drop-shadow(0 0 8px rgba(241,89,15,.9));}
.s3-spark.tail{stroke:none;filter:none;}
.s3-ping{position:absolute;width:0;height:0;pointer-events:none;display:none;}
.s3-motion .s3-ping{display:block;}
.s3-ping::before,.s3-ping::after{content:'';position:absolute;left:-9px;top:-9px;width:18px;height:18px;border-radius:50%;border:2px solid rgba(59,130,246,.6);opacity:0;
  animation:s3Ping 3.2s ease-out infinite;animation-delay:var(--d);}
.s3-ping::after{animation-delay:calc(var(--d) + 1.1s);}
@keyframes s3Pin{from{opacity:0;transform:translate(-50%,-80%);}to{opacity:1;transform:translate(-50%,-100%);}}
@keyframes s3Bob{0%,100%{transform:translate(-50%,-100%);}50%{transform:translate(-50%,calc(-100% - 6px));}}
@keyframes s3Float{0%,100%{transform:translateY(0);}50%{transform:translateY(-10px);}}
@keyframes s3Ping{0%{transform:scale(.35);opacity:.95;}70%{opacity:.25;}100%{transform:scale(2.4);opacity:0;}}

/* sections with soft glows behind */
.s3-sec{position:relative;isolation:isolate;padding:clamp(30px,3.2vw,46px) 0;}
.s3-sec::before{content:'';position:absolute;z-index:-1;inset:-140px 0;pointer-events:none;}
#assistant::before{background:radial-gradient(420px 300px at 92% 18%,rgba(124,140,232,.20),transparent 70%),radial-gradient(420px 300px at 4% 62%,rgba(241,89,15,.13),transparent 70%);}
#panels::before{background:radial-gradient(420px 300px at 96% 30%,rgba(241,89,15,.12),transparent 70%),radial-gradient(420px 300px at 6% 80%,rgba(124,140,232,.18),transparent 70%);}
#how::before{background:radial-gradient(420px 260px at 8% 40%,rgba(241,89,15,.11),transparent 70%),radial-gradient(420px 260px at 92% 70%,rgba(124,140,232,.16),transparent 70%);}
#compliance::before{background:radial-gradient(420px 260px at 10% 60%,rgba(124,140,232,.18),transparent 70%),radial-gradient(420px 260px at 90% 40%,rgba(241,89,15,.12),transparent 70%);}
#who::before{background:radial-gradient(420px 280px at 85% 20%,rgba(241,89,15,.13),transparent 70%),radial-gradient(460px 300px at 8% 80%,rgba(124,140,232,.18),transparent 70%);}
.s3-cta-sec::before{background:radial-gradient(340px 170px at 14% 55%,rgba(124,140,232,.30),transparent 70%),radial-gradient(340px 170px at 82% 45%,rgba(241,89,15,.26),transparent 70%);}
.s3-head{max-width:760px;margin-bottom:36px;}
.s3-head.center{margin-left:auto;margin-right:auto;text-align:center;}
.s3-head.center .s3-eyebrow{justify-content:center;}
.s3 h2{font-size:clamp(30px,3.2vw,44px);line-height:1.08;}
.s3-head p{font-size:18px;color:${N.inkSoft};margin-top:14px;line-height:1.6;}
.s3-head p a{color:${N.orange};font-weight:600;text-decoration:underline;text-underline-offset:3px;}

/* liquid glass */
.s3-glass{position:relative;isolation:isolate;border-radius:22px;
  background:linear-gradient(150deg,rgba(255,255,255,.80) 0%,rgba(255,255,255,.56) 50%,rgba(255,255,255,.70) 100%);
  -webkit-backdrop-filter:blur(16px) saturate(1.7);backdrop-filter:blur(16px) saturate(1.7);
  box-shadow:inset 0 0 0 1px rgba(31,43,77,.08),inset 0 0 18px rgba(31,43,77,.04),inset 0 -6px 12px -8px rgba(31,43,77,.12),inset 0 2px 1px -1px #fff,0 18px 36px -24px rgba(31,43,77,.42),0 6px 14px -10px rgba(31,43,77,.12);}
.s3-glass::after{content:'';position:absolute;inset:0;pointer-events:none;border-radius:inherit;padding:1.3px;z-index:2;
  background:linear-gradient(140deg,#fff 0%,rgba(255,255,255,.45) 24%,rgba(255,255,255,0) 50%,rgba(255,255,255,.2) 72%,rgba(255,255,255,.95) 100%);${MASK}}
.s3-glass::before{content:'';position:absolute;left:8px;right:8px;top:3px;height:min(46%,90px);z-index:-1;pointer-events:none;
  border-radius:16px 16px 50% 50% / 16px 16px 100% 100%;background:linear-gradient(180deg,rgba(255,255,255,.7) 0%,rgba(255,255,255,.12) 60%,rgba(255,255,255,0) 100%);}
@supports not ((backdrop-filter:blur(1px)) or (-webkit-backdrop-filter:blur(1px))){.s3-glass{background:rgba(255,255,255,.92);}}
.s3-glass>*{position:relative;z-index:1;}
.s3-tag{font-size:11px;font-weight:800;padding:4px 10px;border-radius:999px;text-transform:uppercase;letter-spacing:.03em;white-space:nowrap;}
.s3-tag.overdue,.s3-tag.missing{background:#FDE7E7;color:#B4232C;}
.s3-tag.expiring{background:#FFF1DC;color:#93590A;}

/* AI copilot preview */
.s3-assist{display:grid;grid-template-columns:minmax(0,.9fr) minmax(0,1.45fr) minmax(0,.85fr);gap:24px;align-items:start;}
.s3-assist-text h2{font-size:clamp(28px,2.7vw,38px);}
.s3-assist-text>p{font-size:17px;color:${N.inkSoft};line-height:1.55;margin-top:16px;}
.s3-checks{list-style:none;margin-top:22px !important;display:grid;gap:12px;}
.s3-checks li{position:relative;padding-left:32px;font-size:16px;color:${N.inkSoft};line-height:1.5;}
.s3-checks li strong{color:${N.navy};font-weight:700;}
.s3-checks li::before{content:'';position:absolute;left:0;top:2px;width:20px;height:20px;border-radius:50%;
  background:#22A562 url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='white' stroke-width='3.2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 12.5 4 4 8-9'/%3E%3C/svg%3E") center/12px no-repeat;box-shadow:0 0 0 4px rgba(34,165,98,.14);}
.s3-term{padding:10px;}
.s3-term-bar{display:flex;align-items:center;justify-content:space-between;gap:10px;height:34px;padding:0 8px 8px;}
.s3-dots{display:flex;gap:6px;align-items:center;min-width:0;}
.s3-dots i{width:10px;height:10px;border-radius:50%;background:rgba(31,43,77,.18);display:block;flex:none;}
.s3-dots i:first-child{background:#F4A47C;}
.s3-dots span{margin-left:10px;font-size:12.5px;font-weight:600;color:${N.faint};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.s3-demo{font-size:11px;font-weight:800;letter-spacing:.04em;text-transform:uppercase;color:${N.faint};background:rgba(31,43,77,.06);padding:3px 10px;border-radius:999px;flex:none;}
.s3-term-body{background:#fff;border-radius:14px;box-shadow:0 0 0 1px rgba(31,43,77,.08);padding:18px;}
.s3-msgs{min-height:270px;}
.s3-user{margin-left:auto;margin-bottom:14px;width:fit-content;max-width:85%;background:${N.orange};color:#fff;font-weight:600;font-size:14px;padding:10px 16px;border-radius:14px 14px 4px 14px;}
.s3-table{border:1px solid #E9EBF1;border-radius:12px;overflow:hidden;margin-bottom:14px;}
.s3-row{display:grid;grid-template-columns:1.2fr 1fr auto;gap:10px;align-items:center;padding:11px 14px;font-size:13.5px;border-bottom:1px solid #E9EBF1;}
.s3-row:last-child{border-bottom:none;}
.s3-row .n{font-weight:700;color:${N.navy};}
.s3-row .z{color:${N.inkSoft};}
.s3-ai{background:#F7F8FB;border:1px solid #E9EBF1;border-radius:12px;padding:14px 16px;font-size:13.5px;line-height:1.65;color:${N.inkSoft};margin-bottom:14px;}
.s3-ai b{color:${N.navy};}
.s3-input{display:flex;gap:10px;align-items:center;border:1px solid #DDE0E8;border-radius:999px;padding:5px 5px 5px 16px;}
.s3-input span{flex:1;min-width:0;font-size:14px;color:#8A91A8;}
.s3-input a{height:38px;padding:0 18px;font-size:14px;}
.s3-fade{animation:s3FadeUp .38s ease both;}
.s3-examples{padding:18px;}
.s3-label{font-size:12.5px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:${N.faint};margin-bottom:12px;}
.s3-ex{display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;text-align:left;font:inherit;font-size:14px;font-weight:600;color:${N.navy};cursor:pointer;border:0;
  background:rgba(255,255,255,.75);box-shadow:0 0 0 1px rgba(31,43,77,.08);padding:11px 14px;border-radius:12px;margin-bottom:9px;transition:background .2s,box-shadow .2s;}
.s3-ex:hover{background:#fff;}
.s3-ex svg{flex:none;color:${N.orange};}
.s3-ex.on{background:${N.peach};box-shadow:0 0 0 1px rgba(241,89,15,.35);}
.s3-insight{margin-top:14px;background:${N.peach};border-radius:14px;padding:14px 16px;box-shadow:0 0 0 1px rgba(241,89,15,.18);}
.s3-insight .s3-label{color:${N.orange};margin-bottom:6px;}
.s3-insight p{font-size:13.5px;line-height:1.55;color:${N.inkSoft};}
.s3-insight b{color:#9A3412;}
.s3-strip{margin-top:28px;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));}
.s3-strip>div{padding:24px 26px;display:flex;gap:14px;align-items:flex-start;}
.s3-strip>div+div{border-left:1px solid rgba(31,43,77,.08);}
.s3-strip svg{color:${N.brand};flex:none;margin-top:2px;}
.s3-strip h3{font-size:16px;letter-spacing:-0.01em;margin-bottom:4px;}
.s3-strip p{font-size:14px;color:${N.inkSoft};line-height:1.5;}
.s3-note{font-size:14px;color:${N.faint};margin-top:14px;}

/* panels */
.s3-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:22px;}
.s3-card{display:flex;flex-direction:column;padding:28px 26px 26px;transition:transform .3s cubic-bezier(.2,.8,.2,1);}
.s3-card:hover{transform:translateY(-3px);}
.s3-icon{width:48px;height:48px;border-radius:14px;background:${N.peach};color:${N.brand};display:flex;align-items:center;justify-content:center;margin-bottom:18px;box-shadow:inset 0 0 0 1px rgba(241,89,15,.14);}
.s3-card h3{font-size:20px;letter-spacing:-0.015em;margin-bottom:10px;line-height:1.2;}
.s3-card p{font-size:15.5px;color:${N.inkSoft};line-height:1.55;}

/* how it works */
.s3-steps{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:22px;}
.s3-step{padding:26px 24px;}
.s3-num{width:46px;height:46px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:15px;color:#fff;margin-bottom:16px;
  background:linear-gradient(180deg,#E2652B 0%,#C9480F 100%);box-shadow:0 10px 22px -12px rgba(201,71,10,.8);}
.s3-step h3{font-size:18px;letter-spacing:-0.015em;margin-bottom:8px;}
.s3-step p{font-size:15px;color:${N.inkSoft};line-height:1.55;}

/* compliance pills, roles, stats */
.s3-pills{display:flex;flex-wrap:wrap;justify-content:center;gap:12px;}
.s3-pills .s3-glass{display:inline-flex;align-items:center;gap:9px;padding:12px 20px;border-radius:999px;font-size:15px;font-weight:600;color:${N.navy};}
.s3-pills svg{color:${N.brand};flex:none;}
.s3-who{display:flex;flex-wrap:wrap;justify-content:center;gap:16px;}
.s3-role{flex:0 1 calc((100% - 64px) / 5);padding:24px 20px;text-align:center;border-radius:18px !important;}
.s3-role svg{color:${N.brand};margin:0 auto 14px;display:block;}
.s3-role h3{font-size:17px;letter-spacing:-0.015em;margin-bottom:6px;}
.s3-role p{font-size:14px;color:${N.inkSoft};line-height:1.5;}
.s3-stats{display:grid;grid-template-columns:repeat(3,1fr);max-width:860px;margin:0 auto;padding:30px 10px;}
.s3-stat{text-align:center;}
.s3-stat+.s3-stat{border-left:1px solid rgba(31,43,77,.09);}
.s3-stat .v{font-size:clamp(34px,3.4vw,46px);font-weight:760;color:${N.orange};letter-spacing:-0.03em;line-height:1.1;}
.s3-stat .l{font-size:13px;font-weight:700;letter-spacing:.05em;color:${N.faint};text-transform:uppercase;margin-top:6px;}

/* closing card: navy glass */
.s3-cta{position:relative;isolation:isolate;overflow:hidden;display:flex;justify-content:space-between;align-items:center;gap:40px;flex-wrap:wrap;padding:48px 56px;border-radius:22px;
  background:radial-gradient(60% 140% at 100% 100%,rgba(241,89,15,.30),transparent 60%),linear-gradient(120deg,#1C2748 0%,#25335E 100%);
  box-shadow:0 26px 54px -26px rgba(24,35,63,.6),0 8px 18px -10px rgba(24,35,63,.3),inset 0 1px 1px rgba(255,255,255,.35);}
.s3-cta::after{content:'';position:absolute;inset:0;pointer-events:none;border-radius:inherit;padding:1.2px;
  background:linear-gradient(135deg,rgba(255,255,255,.55),rgba(255,255,255,.08) 35%,rgba(255,255,255,.03) 60%,rgba(255,255,255,.30) 85%,rgba(255,255,255,.5));${MASK}}
.s3-cta>div:first-child{flex:1 1 420px;max-width:600px;}
.s3-cta h2{color:#fff;font-size:clamp(26px,2.6vw,36px);}
.s3-cta p{color:#D3D8E6;font-size:17px;margin-top:12px;line-height:1.55;}
.s3-cta-actions{display:flex;gap:14px;flex-wrap:wrap;}
.s3-cta .s3-btn.outline{background:rgba(255,255,255,.10);border-color:rgba(255,255,255,.55);color:#fff;box-shadow:inset 0 1px 0 rgba(255,255,255,.35);}
.s3-cta .s3-btn.outline:hover{background:rgba(255,255,255,.18);border-color:#fff;}

/* footer + wordmark */
.s3-foot{padding-top:40px;}
.s3-foot-grid{display:grid;grid-template-columns:1.4fr repeat(3,1fr);border-top:1px solid #DDE0E8;padding-top:36px;}
.s3-foot-grid>div{padding:4px 28px;}
.s3-foot-grid>div+div{border-left:1px solid #DDE0E8;}
.s3-foot-grid>div:first-child{padding-left:0;}
.s3-foot-brand .s3-logo img{width:26px;}
.s3-foot-brand .s3-logo span{font-size:17px;}
.s3-foot-brand p{font-size:15px;color:${N.inkSoft};margin-top:14px;max-width:260px;line-height:1.55;}
.s3-foot-col h5{font-size:16px;margin-bottom:12px;letter-spacing:-0.01em;}
.s3-foot-col a{display:block;font-size:15.5px;color:${N.inkSoft};line-height:1.6;padding:3px 0;}
.s3-foot-col a:hover{color:${N.orange};}
.s3-mark{margin-top:40px;overflow:hidden;background:radial-gradient(ellipse 50% 90% at 85% 0%,rgba(241,89,15,.22),transparent 70%),linear-gradient(120deg,#1C2748 0%,#25335E 100%);}
.s3-mark .s3-wrap{padding-top:clamp(28px,4vw,56px);padding-bottom:clamp(24px,3vw,44px);}
.s3-mark-word{display:flex;align-items:center;justify-content:center;font-weight:700;color:#fff;white-space:nowrap;font-size:min(200px,calc((100vw - 80px) / 5.95));line-height:.9;letter-spacing:-0.04em;}
.s3-mark-word img{height:.8em;width:auto;margin-right:.14em;flex:none;}
.s3-mark-word b{color:${N.brand};}
.s3-mark-rule{height:1px;margin-top:clamp(20px,2.6vw,36px);background:rgba(255,255,255,.22);}
.s3-copy{padding-top:16px;font-size:13px;color:#C3CCE0;text-align:center;}

/* motion */
.s3-motion .s3-reveal{opacity:0;transform:translateY(18px);transition:opacity .7s ease,transform .8s cubic-bezier(.2,.7,.2,1);}
.s3-motion .s3-reveal.in{opacity:1;transform:none;}
@keyframes s3Rise{from{opacity:0;transform:translateY(22px);filter:blur(4px);}to{opacity:1;transform:none;filter:blur(0);}}
@keyframes s3Blob{0%{transform:translate3d(0,0,0) scale(1);}50%{transform:translate3d(3%,-4%,0) scale(1.06);}100%{transform:translate3d(-2%,3%,0) scale(.97);}}
@keyframes s3Caret{0%,100%{opacity:1;}50%{opacity:0;}}
@keyframes s3FadeUp{from{opacity:0;transform:translateY(6px);}to{opacity:1;transform:translateY(0);}}

/* breakpoints */
@media (max-width:1240px){.s3-links{gap:20px;}}
@media (max-width:1100px){.s3-links a.opt{display:none;}
  .s3-assist{grid-template-columns:minmax(0,1fr) minmax(0,1fr);}.s3-assist-text{grid-column:1 / -1;max-width:720px;}
  .s3-strip{grid-template-columns:1fr 1fr;}.s3-strip>div:nth-child(3){border-left:0;}.s3-strip>div:nth-child(n+3){border-top:1px solid rgba(31,43,77,.08);}
  .s3-role{flex-basis:calc((100% - 32px) / 3);}.s3-steps{grid-template-columns:1fr 1fr;}}
@media (max-width:1000px){.s3-grid{grid-template-columns:1fr 1fr;}}
@media (max-width:960px){.s3-links{display:none;}}
@media (max-width:760px){
  .s3-assist{grid-template-columns:minmax(0,1fr);}.s3-strip{grid-template-columns:1fr;}.s3-strip>div+div{border-left:0;border-top:1px solid rgba(31,43,77,.08);}
  .s3-row{grid-template-columns:1fr auto;}.s3-row .z{display:none;}
  .s3-foot-grid{grid-template-columns:1fr 1fr;row-gap:24px;}.s3-foot-grid>div{padding:0 12px;}.s3-foot-grid>div:first-child{grid-column:1 / -1;padding:0;}
  .s3-foot-grid>div:nth-child(2),.s3-foot-grid>div:nth-child(4){border-left:0;padding-left:0;}.s3-mark-word{font-size:calc((100vw - 32px) / 5.95);}}
@media (max-width:700px){.s3-cta{padding:34px 26px;gap:26px;}.s3-role{flex-basis:calc((100% - 16px) / 2);padding:20px 14px;}.s3-head{margin-bottom:26px;}}
@media (max-width:680px){.s3-grid,.s3-steps{grid-template-columns:1fr;}.s3-card{padding:24px 22px 22px;}}
@media (min-width:640px){.s3-line{white-space:nowrap;}}
@media (max-width:640px){
  .s3-wrap{padding:0 16px;}.s3-header{padding-top:8px;margin-bottom:-72px;}.s3-header .s3-wrap{padding:0 10px;}
  .s3-nav{height:60px;padding:0 8px 0 18px;gap:12px;}.s3-pill{height:42px;padding:0 16px;font-size:14px;}.s3-logo span{font-size:18px;}
  .s3-hero{padding-top:100px;}.s3-hero .s3-lead{font-size:17px;}.s3-btn{height:50px;padding:0 24px;font-size:15.5px;}
  .s3-pin{display:none;}.s3-art{margin-top:28px;}.s3-line{display:inline;}.s3-line+.s3-line::before{content:' ';}.s3-hero .s3-standards{column-gap:18px;}.s3-standards>span{border-left:0;padding:0;}.s3-stats{grid-template-columns:1fr;padding:10px 20px;}.s3-stat{padding:18px 0;}.s3-stat+.s3-stat{border-left:0;border-top:1px solid rgba(31,43,77,.09);}}
@media (max-width:420px){.s3-actions .line{display:none;}}
@media (prefers-reduced-motion:reduce){.s3 *,.s3 *::before{animation:none !important;transition:none !important;}}
`;

// ---------------------------------------------------------------------------
// Content (true to what Site360 does today; the assistant is in development)
// ---------------------------------------------------------------------------
// Labels over the hero illustration: only what Site360 does today (no remote or at-home visits, no remote screening).
// x, y = % of the image; the label's bottom-centre sits there.
const heroPins = [
  { label: 'IP & supplies', icon: Pill, x: 14, y: 13.5 },
  { label: 'Site coordinator workspace', icon: Laptop, x: 44, y: 25 },
  { label: 'Participant portal', icon: UserRound, x: 86, y: 13 },
  { label: 'Participant diaries', icon: NotebookPen, x: 63, y: 40 },
  { label: 'Monitoring visits', icon: MonitorCheck, x: 87, y: 46 },
  { label: 'Safety reporting', icon: ShieldAlert, x: 33, y: 80 },
  { label: 'ISF & close-out', icon: FolderCheck, x: 89, y: 86 },
];
// The blue connection dots in the illustration (% of the image); rings pulse from them one after another.
const heroPings = [[40.4, 25.5], [56.2, 32.4], [51.6, 51.5], [49.9, 60.8], [45.4, 66], [41.3, 70.9], [77.3, 43.8], [74.1, 59.6], [69.4, 71.3]];
// The blue lines in the illustration, traced in image pixels (1754 x 897); an orange spark runs along each (t = seconds to travel).
const heroRoutes = [
  { d: 'M665,207 L800,274', t: 2.2 },
  { d: 'M925,328 L1066,243', t: 2.4 },
  { d: 'M1277,220 L1335,252 Q1360,268 1335,290 L1290,322 Q1265,345 1300,365 L1355,393 L1410,423 Q1440,445 1410,468 L1300,535', t: 6 },
  { d: 'M1355,393 L1442,341', t: 1.6 },
  { d: 'M1300,535 L1400,587', t: 1.8 },
  { d: 'M868,437 L905,462 L850,495 Q832,515 860,532 L920,568 Q940,578 960,566 L992,548', t: 4 },
  { d: 'M780,600 L875,545', t: 1.8 },
  { d: 'M670,608 L772,665', t: 1.8 },
  { d: 'M1287,606 L1218,640 L1160,672 Q1128,692 1145,718 L1180,737', t: 3 },
];

const panels = [
  { icon: LayoutGrid, title: 'Site dashboard', desc: 'Site health, enrolment progress, deadlines and action items: what a coordinator needs every morning.' },
  { icon: FolderOpen, title: 'Investigator Site File', desc: 'A full ISF on the CDISC ISF Reference Model, with site-scoped document control and a hash-chained audit trail.' },
  { icon: Users, title: 'Participants', desc: 'Invite participants to the Participant360 portal and follow their diary entries and alerts.' },
  { icon: AlertTriangle, title: 'Safety reporting', desc: 'AE and SAE log with severity, protocol deviations and corrective actions, kept inspection-ready.' },
  { icon: Search, title: 'Monitoring visits', desc: 'SIV, IMV and close-out visits with action items you can assign and follow to closure.' },
  { icon: User, title: 'Staff & delegation', desc: 'Delegation of authority log, staff qualifications and GCP training records in one place.' },
  { icon: Briefcase, title: 'IP & supplies', desc: 'Investigational product accountability and inventory, with expiry dates in view.' },
  { icon: TrendingUp, title: 'Payments', desc: 'Milestone-based payment tracking aligned to your site agreement.' },
  { icon: FileText, title: 'Queries', desc: 'Send monitoring queries to the right person and keep every answer on the audit trail.' },
];
const steps = [
  { title: 'Site setup', desc: 'Your sponsor or CRO creates your site in Trial360 OS and invites you with a secure link.' },
  { title: 'Set up your ISF', desc: 'Upload site documents, build your delegation log and add your study team.' },
  { title: 'Enrol participants', desc: 'Invite participants to their portal and start collecting diary entries from day one.' },
  { title: 'Stay inspection-ready', desc: 'Site health updates as work happens, and every action is on the audit trail.' },
];
const pills = [
  { icon: ShieldCheck, label: 'ICH E6(R3) aligned' },
  { icon: ClipboardCheck, label: '21 CFR Part 11 ready' },
  { icon: Users, label: 'Role-based access' },
  { icon: FileText, label: 'Full audit trail' },
  { icon: Lock, label: 'Data security' },
  { icon: Download, label: 'Inspection-ready exports' },
];
const roles = [
  { icon: User, title: 'CRCs', desc: 'Day-to-day site work, from ISF to enrolment.' },
  { icon: Briefcase, title: 'Principal Investigators', desc: 'Oversight without the admin load.' },
  { icon: FileText, title: 'Sub-Investigators', desc: 'Delegated tasks and safety sign-off.' },
  { icon: Search, title: 'CRAs / Monitors', desc: 'Visit preparation and action items.' },
  { icon: LayoutGrid, title: 'Sponsors', desc: 'A clear view across every site.' },
  { icon: Building2, title: 'CROs', desc: 'Many sites, one clear view.' },
  { icon: FileText, title: 'Regulatory Coordinators', desc: 'IRB submissions and continuing review.' },
  { icon: Briefcase, title: 'IP & Pharmacy', desc: 'Product accountability and custody.' },
  { icon: ShieldCheck, title: 'QA / Auditors', desc: 'Read-only access with full traceability.' },
  { icon: Home, title: 'Site Directors', desc: 'Site health and staffing at a glance.' },
];
const stats = [
  { v: 9, l: 'Site panels' },
  { v: 10, l: 'Site roles supported' },
  { v: 4, l: 'Steps to go live' },
];

type Demo = { q: string; rows?: [string, string, 'overdue' | 'missing' | 'expiring'][]; text?: string };
const DEMO: Demo[] = [
  { q: "What's outstanding before my monitoring visit?", rows: [['Delegation log update', 'Staff & delegation', 'overdue'], ['SAE follow-up report', 'Safety reporting', 'overdue'], ['GCP refresher training', 'Staff & delegation', 'expiring'], ['IP accountability log', 'IP & supplies', 'missing']] },
  { q: 'Who is delegated for informed consent right now?', text: '<b>Dr. Patel</b> (PI) and <b>J. Rivera</b> (CRC) are delegated for informed consent. J. Rivera\'s GCP certificate <b>expires in 21 days</b>.' },
  { q: 'Show overdue safety reports for this site.', rows: [['SAE follow-up · Participant 104', 'Safety reporting', 'overdue'], ['AE severity review · Participant 117', 'Safety reporting', 'overdue']] },
  { q: 'Draft a note to file for this deviation.', text: 'Here is a <b>draft</b> note to file for the missed visit window on Participant 109. A person reviews, edits and files it; <b>nothing is filed until they do</b>.' },
  { q: 'Which training records expire this month?', rows: [['GCP certificate · J. Rivera', 'Staff & delegation', 'expiring'], ['IATA training · M. Chen', 'Staff & delegation', 'expiring']] },
];
const TAG: Record<string, string> = { overdue: 'Overdue', missing: 'Missing', expiring: 'Expiring' };

// ---------------------------------------------------------------------------
// Pieces
// ---------------------------------------------------------------------------
const REDUCE = '(prefers-reduced-motion: reduce)';
function subscribeMotion(cb: () => void) {
  const mq = window.matchMedia(REDUCE);
  mq.addEventListener('change', cb);
  return () => mq.removeEventListener('change', cb);
}
const motionNow = () => 'IntersectionObserver' in window && !window.matchMedia(REDUCE).matches;

/** Hero illustration with labels; decorative (the lead paragraph names the same features). */
function HeroArt({ motion }: { motion: boolean }) {
  return (
    <div className="s3-art" aria-hidden="true">
      <img src="/images/site360/hero-site-operations.webp" width={1754} height={897} alt="" fetchPriority="high" />
      {/* Orange sparks travel the blue lines from point to point. SMIL ignores reduced motion, so render only with motion. */}
      {motion && (
        <svg className="s3-flow" viewBox="0 0 1754 897">
          {heroRoutes.map((r, i) => {
            const dur = `${(r.t / 0.7).toFixed(2)}s`;
            return (
              <g key={i}>
                <path id={`s3-route-${i}`} d={r.d} fill="none" />
                {[0, 0.14].map((lag, k) => {
                  const begin = `${(1.6 + i * 0.55 + lag).toFixed(2)}s`;
                  return (
                    <circle key={k} r={k ? 6 : 10} className={k ? 's3-spark tail' : 's3-spark'} opacity="0">
                      <animateMotion dur={dur} begin={begin} repeatCount="indefinite" calcMode="linear" keyPoints="0;1;1" keyTimes="0;0.7;1">
                        <mpath href={`#s3-route-${i}`} />
                      </animateMotion>
                      <animate attributeName="opacity" values={k ? '0;.5;.5;0;0' : '0;1;1;0;0'} keyTimes="0;0.08;0.62;0.7;1" dur={dur} begin={begin} repeatCount="indefinite" />
                    </circle>
                  );
                })}
              </g>
            );
          })}
        </svg>
      )}
      {heroPins.map((p, i) => (
        <span className="s3-pin" key={p.label} style={{ left: `${p.x}%`, top: `${p.y}%`, animationDelay: `${0.7 + i * 0.09}s, ${1.4 + i * 0.6}s` }}>
          <p.icon size={16} strokeWidth={2} />{p.label}
        </span>
      ))}
      {heroPings.map(([x, y], i) => (
        <i className="s3-ping" key={i} style={{ left: `${x}%`, top: `${y}%`, ['--d' as string]: `${1.5 + i * 0.45}s` }} />
      ))}
    </div>
  );
}

/** Hero heading that types itself (same as the platform and TMF360 pages); screen readers get the whole text. */
function TypedHeading({ lines, motion }: { lines: string[]; motion: boolean }) {
  const total = lines.reduce((s, l) => s + l.length, 0);
  const offsets = lines.map((_, li) => lines.slice(0, li).reduce((s, l) => s + l.length, 0));
  const [typed, setTyped] = useState(0);
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!motion) return;
    let i = 0; let t: ReturnType<typeof setTimeout>;
    const ends = new Set(offsets.map((o, li) => o + lines[li].length));
    const flat = lines.join('');
    const step = () => {
      i += 1; setTyped(i);
      if (i >= total) { t = setTimeout(() => setDone(true), 2600); return; }
      t = setTimeout(step, ends.has(i) ? 520 : flat[i - 1] === ' ' ? 120 : 75 + Math.random() * 45);
    };
    t = setTimeout(step, 500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [motion]);
  const n = motion ? typed : total; // without motion the heading shows in full
  return (
    <h1>
      {lines.map((line, li) => (
        <span className="s3-line" key={li}>
          <span className="s3-sr">{line}</span>
          <span aria-hidden="true">
            {motion && li === 0 && n === 0 && <span className="s3-caret" />}
            {line.split('').map((ch, ci) => {
              const idx = offsets[li] + ci + 1;
              return (
                <span key={idx}>
                  <span className={`s3-ch${idx <= n ? ' on' : ''}`}>{ch}</span>
                  {motion && idx === n && <span className={`s3-caret${done ? ' done' : ''}`} />}
                </span>
              );
            })}
          </span>
        </span>
      ))}
    </h1>
  );
}

function CopilotPreview({ motion }: { motion: boolean }) {
  const [cur, setCur] = useState(0);
  const [showAnswer, setShowAnswer] = useState(true);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const show = (i: number) => { setCur(i); setShowAnswer(false); setTimeout(() => setShowAnswer(true), 380); };
  const start = () => { if (motion) timer.current = setInterval(() => setCur((c) => { const nx = (c + 1) % DEMO.length; setShowAnswer(false); setTimeout(() => setShowAnswer(true), 380); return nx; }), 5200); };
  useEffect(() => { start(); return () => { if (timer.current) clearInterval(timer.current); }; // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [motion]);
  const d = DEMO[cur];
  return (
    <>
      <div className="s3-term s3-glass s3-reveal">
        <div className="s3-term-bar"><div className="s3-dots"><i /><i /><i /><span>Site360 · AI assistant · Site 101</span></div><span className="s3-demo">Preview</span></div>
        <div className="s3-term-body">
          <div className="s3-msgs" aria-live="polite">
            <div className="s3-user s3-fade" key={`q${cur}`}>{d.q}</div>
            {showAnswer && (d.rows ? (
              <div className="s3-table s3-fade">
                {d.rows.map((r) => <div className="s3-row" key={r[0]}><span className="n">{r[0]}</span><span className="z">{r[1]}</span><span className={`s3-tag ${r[2]}`}>{TAG[r[2]]}</span></div>)}
              </div>
            ) : <div className="s3-ai s3-fade" dangerouslySetInnerHTML={{ __html: d.text ?? '' }} />)}
          </div>
          <div className="s3-input"><span>Ask about your site…</span><a href="/site360/book-demo" className="s3-pill solid">Ask</a></div>
        </div>
      </div>
      <div className="s3-examples s3-glass s3-reveal">
        <p className="s3-label">Try these examples</p>
        {DEMO.map((e, i) => (
          <button type="button" key={e.q} className={`s3-ex${i === cur ? ' on' : ''}`} onClick={() => { if (timer.current) clearInterval(timer.current); show(i); start(); }}>
            {e.q} <ArrowRight size={14} strokeWidth={2.4} />
          </button>
        ))}
        <div className="s3-insight">
          <p className="s3-label">Insight</p>
          <p>Site 101 has <b>4 open items</b> before the visit on the 23rd. <b>2 are overdue.</b></p>
        </div>
      </div>
    </>
  );
}

function Stats({ motion }: { motion: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  // 0 to 1, counted up once the bar is seen; starts at 1 so the real numbers show if the count never runs.
  const [progress, setProgress] = useState(1);
  useEffect(() => {
    if (!motion || !ref.current) return;
    let raf = 0;
    const io = new IntersectionObserver((en) => {
      if (!en[0].isIntersecting) return;
      io.disconnect();
      const t0 = performance.now();
      const tick = (now: number) => {
        const p = Math.min(1, (now - t0) / 1300);
        setProgress(p);
        if (p < 1) raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    }, { threshold: 0.3 });
    io.observe(ref.current);
    return () => { io.disconnect(); cancelAnimationFrame(raf); };
  }, [motion]);
  const vals = stats.map((s) => Math.round(s.v * (1 - Math.pow(1 - progress, 3))));
  return (
    <div className="s3-stats s3-glass s3-reveal" ref={ref}>
      {stats.map((s, i) => (
        <div className="s3-stat" key={s.l}>
          <div className="v"><span aria-hidden="true">{vals[i]}</span><span className="s3-sr">{s.v}</span></div>
          <div className="l">{s.l}</div>
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------
export default function Site360HomePage() {
  const root = useRef<HTMLDivElement>(null);
  // Motion only in a browser with IntersectionObserver and without reduced motion (false on the server).
  const motion = useSyncExternalStore(subscribeMotion, motionNow, () => false);
  useEffect(() => {
    if (!motion || !root.current) return;
    const io = new IntersectionObserver((entries) => {
      entries.forEach((en) => { if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); } });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
    root.current.querySelectorAll('.s3-reveal').forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [motion]);

  return (
    <div ref={root} className={`s3${motion ? ' s3-motion' : ''}`}>
      <link rel="stylesheet" href="/fonts/fonts.css" />
      <style>{CSS}</style>

      <header className="s3-header">
        <div className="s3-wrap">
          <nav className="s3-nav" aria-label="Main">
            <a href="/site360/home" className="s3-logo" aria-label="Site360 home">
              <img src="/images/home/logo-mark.png" width={157} height={139} alt="" />
              <span>Site<b>360</b></span>
            </a>
            <div className="s3-links">
              <a href="#panels">Platform</a>
              <a href="#assistant" className="opt">AI Copilot</a>
              <a href="#how">How it works</a>
              <a href="#compliance">Compliance</a>
              <a href="#who" className="opt">Who it&apos;s for</a>
            </div>
            <div className="s3-actions">
              <a href="/site360/login" className="s3-pill line">Sign in</a>
              <a href="/site360/book-demo" className="s3-pill solid">Book a demo</a>
            </div>
          </nav>
        </div>
      </header>

      <main id="main">
        <div className="s3-hero">
          <div className="s3-wrap s3-hero-in">
            <div>
              <TypedHeading lines={['The site operations platform', 'built for clinical research.']} motion={motion} />
              <p className="s3-lead">Site360 gives coordinators, investigators and site teams one place to run an inspection-ready site: the ISF, delegation, participants, safety reporting and monitoring visits.</p>
              <div className="s3-ctas">
                <a className="s3-btn primary" href="/site360/book-demo">Book a demo <ArrowRight size={18} strokeWidth={2.4} /></a>
                <a className="s3-btn outline" href="/site360/login">Sign in to Site360</a>
              </div>
              <p className="s3-standards">
                {['21 CFR Part 11', 'ICH E6(R3)', 'CDISC ISF model'].map((s) => (
                  <span key={s}><i className="s3-tick" aria-hidden="true"><Check size={15} strokeWidth={2.6} /></i>{s}</span>
                ))}
              </p>
            </div>
            <HeroArt motion={motion} />
          </div>
        </div>

        <section className="s3-sec" id="panels">
          <div className="s3-wrap">
            <div className="s3-head s3-reveal">
              <p className="s3-eyebrow">The platform</p>
              <h2>Built for the coordinator. Ready for the inspector.</h2>
              <p>Every panel is designed around how site teams actually work.</p>
            </div>
            <div className="s3-grid">
              {panels.map((p) => (
                <div className="s3-card s3-glass s3-reveal" key={p.title}>
                  <div className="s3-icon"><p.icon size={22} strokeWidth={2} /></div>
                  <h3>{p.title}</h3>
                  <p>{p.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="s3-sec" id="assistant">
          <div className="s3-wrap">
            <div className="s3-assist">
              <div className="s3-assist-text s3-reveal">
                <p className="s3-eyebrow">AI Copilot <span className="s3-soon">In development</span></p>
                <h2>Ask about your site. Get answers you can check.</h2>
                <p>We&apos;re building a site assistant that works like a careful coordinator: it watches your site&apos;s records and gets work ready for your team.</p>
                <ul className="s3-checks">
                  <li><strong>Every answer links to its records</strong>, so you can open and check them</li>
                  <li><strong>Prepares regulated work for a person to approve</strong>, under their own name</li>
                  <li><strong>Never signs, submits or decides</strong> anything on its own</li>
                </ul>
              </div>
              <CopilotPreview motion={motion} />
            </div>
            <div className="s3-strip s3-glass s3-reveal">
              <div><FileText size={26} strokeWidth={1.8} /><div><h3>Answers with sources</h3><p>Each fact links to the record it came from.</p></div></div>
              <div><Sparkles size={26} strokeWidth={1.8} /><div><h3>AI prepares, people approve</h3><p>Regulated steps wait for a named person.</p></div></div>
              <div><ShieldCheck size={26} strokeWidth={1.8} /><div><h3>Inspection-ready</h3><p>Spot overdue and missing items early.</p></div></div>
              <div><ToggleRight size={26} strokeWidth={1.8} /><div><h3>Your choice</h3><p>The assistant can be switched off for your site.</p></div></div>
            </div>
            <p className="s3-note">A preview of a feature in development. The site, people and numbers are fictional.</p>
          </div>
        </section>

        <section className="s3-sec" id="how">
          <div className="s3-wrap">
            <div className="s3-head center s3-reveal">
              <p className="s3-eyebrow">How it works</p>
              <h2>From activation to close-out.</h2>
            </div>
            <div className="s3-steps">
              {steps.map((s, i) => (
                <div className="s3-step s3-glass s3-reveal" key={s.title}>
                  <div className="s3-num">{String(i + 1).padStart(2, '0')}</div>
                  <h3>{s.title}</h3>
                  <p>{s.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="s3-sec" id="compliance">
          <div className="s3-wrap">
            <div className="s3-head center s3-reveal">
              <p className="s3-eyebrow">Compliance</p>
              <h2>Designed to support the standards inspectors check.</h2>
              <p>The evidence for each control is on our <a href="/trust">Trust page</a>.</p>
            </div>
            <div className="s3-pills s3-reveal">
              {pills.map((p) => <span className="s3-glass" key={p.label}><p.icon size={18} strokeWidth={2} />{p.label}</span>)}
            </div>
          </div>
        </section>

        <section className="s3-sec" id="who">
          <div className="s3-wrap">
            <div className="s3-head center s3-reveal">
              <p className="s3-eyebrow">Who it&apos;s for</p>
              <h2>Every role in site operations.</h2>
            </div>
            <div className="s3-who">
              {roles.map((r) => (
                <div className="s3-role s3-glass s3-reveal" key={r.title}>
                  <r.icon size={30} strokeWidth={1.8} />
                  <h3>{r.title}</h3>
                  <p>{r.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="s3-sec">
          <div className="s3-wrap"><Stats motion={motion} /></div>
        </section>

        <section className="s3-sec s3-cta-sec">
          <div className="s3-wrap">
            <div className="s3-cta s3-reveal">
              <div>
                <h2>Turn your site into inspection-ready operations.</h2>
                <p>Move beyond scattered spreadsheets. See how Site360 keeps your site ready at every stage of the trial, with a study like yours.</p>
              </div>
              <div className="s3-cta-actions">
                <a className="s3-btn primary" href="/site360/book-demo">Book a demo</a>
                <a className="s3-btn outline" href="/trial360.html">Explore the platform</a>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="s3-foot">
        <div className="s3-wrap">
          <div className="s3-foot-grid">
            <div className="s3-foot-brand">
              <a href="/" className="s3-logo"><img src="/images/home/logo-mark.png" width={157} height={139} alt="" /><span>Trial360 <b>OS</b></span></a>
              <p>Clinical trial software for sponsors, CROs and sites.</p>
            </div>
            <div className="s3-foot-col">
              <h5>Site360</h5>
              <a href="#panels">Platform</a>
              <a href="#assistant">AI Copilot</a>
              <a href="#how">How it works</a>
              <a href="#compliance">Compliance</a>
            </div>
            <div className="s3-foot-col">
              <h5>Modules</h5>
              <a href="/landing.html">TMF360</a>
              <a href="/site360/home">Site360</a>
              <a href="/participant360">Participant360</a>
              <a href="/trialfinder360.html">Find a Clinical Trial</a>
            </div>
            <div className="s3-foot-col">
              <h5>Company</h5>
              <a href="/contact.html">Talk to sales</a>
              <a href="/trust">Trust Center</a>
              <a href="/blog">Blog</a>
              <a href="/site360/login">Sign in</a>
            </div>
          </div>
        </div>
        <div className="s3-mark">
          <div className="s3-wrap">
            <div className="s3-mark-word" aria-hidden="true"><img src="/images/home/logo-mark-light.png" width={157} height={139} alt="" loading="lazy" />Trial360&nbsp;<b>OS</b></div>
            <div className="s3-mark-rule" />
            <p className="s3-copy">&copy; {new Date().getUTCFullYear()} Trial360 OS. All rights reserved.</p>
          </div>
        </div>
      </footer>
    </div>
  );
}
