'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';

// Step, calendar and pill helpers the page's effect puts on window (kept from the original form).
type DemoWindow = Window & {
  __goStep: (n: number) => void;
  __calNav: (dir: number) => void;
  __selectPill: (el: HTMLElement, groupId: string) => void;
  __toggleFeature: (el: HTMLElement) => void;
};
const demoWin = () => window as unknown as DemoWindow;

export default function BookDemoPage() {
  const [formData, setFormData] = useState({
    fullName: '',
    email: '',
    organisation: '',
    role: 'Sponsor',
    trialPhase: 'Phase II',
    teamSize: '6-20',
    message: '',
    selectedDate: '',
    selectedTime: '',
  });
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [honeypot, setHoneypot] = useState(''); // hidden "website" field; people never see or fill it
  const [fieldErrors, setFieldErrors] = useState<{ fullName?: string; email?: string; organisation?: string }>({});

  // Step 1 needs a name, a valid email (work or personal, e.g. Gmail) and an organisation before moving on.
  function continueFromAboutYou() {
    const errors: typeof fieldErrors = {};
    if (!formData.fullName.trim()) errors.fullName = 'Enter your full name';
    const email = formData.email.trim();
    if (!email) errors.email = 'Enter your email';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.email = 'Enter a valid email';
    if (!formData.organisation.trim()) errors.organisation = 'Enter your organisation';
    setFieldErrors(errors);
    if (Object.keys(errors).length === 0) demoWin().__goStep(1);
  }

  async function submitDemo() {
    if (!formData.selectedDate || !formData.selectedTime) return;
    setSubmitting(true);
    setSubmitError('');
    // Part 43 E: saved on the server, which also tells the Trial360 OS team by email.
    let failure = '';
    try {
      const res = await fetch('/api/v1/demo-requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          full_name: formData.fullName,
          email: formData.email,
          organisation: formData.organisation,
          role: formData.role,
          trial_phase: formData.trialPhase,
          team_size: formData.teamSize,
          message: formData.message,
          selected_date: formData.selectedDate,
          selected_time: formData.selectedTime,
          website: honeypot,
        }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        const details = body?.error?.details as { message: string }[] | undefined;
        failure = details?.[0]?.message ?? body?.error?.message ?? 'Something went wrong';
      }
    } catch {
      failure = 'Check your connection';
    }
    if (failure) {
      setSubmitError('Your request could not be saved: ' + failure + '. Please try again.');
      setSubmitting(false);
      return;
    }
    setSubmitting(false);
    demoWin().__goStep(3);
  }

  useEffect(() => {
    let current = 0;
    const progWidths = ['33%', '66%', '100%', '100%'];
    let calYear = 0, calMonth = 0;
    let selectedDate: string | null = null;
    let selectedTime: string | null = null;
    const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
    const TIMES = ['09:00','09:30','10:00','10:30','11:00','11:30','12:00','12:30','13:00','13:30','14:00','14:30','15:00','15:30','16:00','16:30','17:00'];

    function updateIndicators(n: number) {
      [0, 1, 2].forEach(i => {
        const ind = document.getElementById('ind-' + i);
        if (!ind) return;
        const circle = ind.querySelector('.ind-circle') as HTMLElement;
        const label = ind.querySelector('.ind-label') as HTMLElement;
        const lineFill = document.getElementById('line-' + i);
        if (i < n) {
          circle.style.cssText = 'background:#10B981;color:#fff;border:none;width:24px;height:24px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:600;transition:all .3s;flex-shrink:0;';
          circle.innerHTML = '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>';
          label.style.color = '#10B981';
          if (lineFill) (lineFill as HTMLElement).style.width = '100%';
        } else if (i === n) {
          circle.style.cssText = 'background:#E8601C;color:#fff;border:none;width:24px;height:24px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:600;transition:all .3s;flex-shrink:0;';
          circle.innerHTML = String(i + 1);
          label.style.color = '#E8601C';
        } else {
          circle.style.cssText = 'background:#F3F4F6;border:0.5px solid #E5E7EB;color:#6B7280;width:24px;height:24px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:600;transition:all .3s;flex-shrink:0;';
          circle.innerHTML = String(i + 1);
          label.style.color = '#6B7280';
          if (lineFill) (lineFill as HTMLElement).style.width = '0';
        }
      });
    }

    function goStep(n: number) {
      const dir = n > current ? 'left' : 'right';
      const cur = document.getElementById('step-' + current);
      const nxt = document.getElementById('step-' + n);
      if (!cur || !nxt) return;
      cur.style.animation = dir === 'left' ? 'slideOutLeft .2s ease forwards' : 'slideOutRight .2s ease forwards';
      setTimeout(() => {
        cur.classList.remove('active'); cur.style.animation = ''; cur.style.display = 'none';
        nxt.style.display = 'flex'; nxt.style.animation = dir === 'left' ? 'slideInRight .3s ease' : 'slideInLeft .3s ease';
        nxt.classList.add('active'); current = n;
        const pb = document.getElementById('progress-bar');
        if (pb) pb.style.width = progWidths[n];
        updateIndicators(n);
        if (n === 2) initCal();
      }, 185);
    }

    function initCal() {
      const now = new Date();
      calYear = now.getFullYear();
      calMonth = now.getMonth();
      renderCal();
    }

    function calNav(dir: number) {
      calMonth += dir;
      if (calMonth > 11) { calMonth = 0; calYear++; }
      if (calMonth < 0) { calMonth = 11; calYear--; }
      renderCal();
    }

    function renderCal() {
      const label = document.getElementById('cal-month-label');
      if (label) label.textContent = MONTHS[calMonth] + ' ' + calYear;
      const grid = document.getElementById('cal-grid');
      if (!grid) return;
      grid.innerHTML = '';
      const firstDay = new Date(calYear, calMonth, 1);
      let startDow = firstDay.getDay() - 1;
      if (startDow < 0) startDow = 6;
      const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();
      const today = new Date(); today.setHours(0, 0, 0, 0);
      for (let i = 0; i < startDow; i++) {
        const empty = document.createElement('div');
        empty.style.cssText = 'height:34px;';
        grid.appendChild(empty);
      }
      for (let d = 1; d <= daysInMonth; d++) {
        const date = new Date(calYear, calMonth, d);
        const dow = date.getDay();
        const isWeekend = dow === 0 || dow === 6;
        const isPast = date < today;
        const dateStr = date.toISOString().split('T')[0];
        const isSelected = selectedDate === dateStr;
        const cell = document.createElement('div');
        cell.style.cssText = `height:34px;display:flex;align-items:center;justify-content:center;border-radius:8px;font-size:12px;font-weight:${isSelected ? '600' : '400'};cursor:${isWeekend || isPast ? 'default' : 'pointer'};background:${isSelected ? '#E8601C' : isWeekend || isPast ? 'transparent' : '#FFFFFF'};color:${isSelected ? '#fff' : isWeekend || isPast ? '#E5E7EB' : '#111827'};border:${isSelected ? 'none' : isWeekend || isPast ? 'none' : '0.5px solid #E5E7EB'};transition:all .15s;`;
        cell.textContent = String(d);
        if (!isWeekend && !isPast) {
          cell.onmouseenter = function () { if (!isSelected) (this as HTMLElement).style.borderColor = '#E8601C'; };
          cell.onmouseleave = function () { if (!isSelected) (this as HTMLElement).style.borderColor = '#E5E7EB'; };
          cell.onclick = () => selectDate(dateStr, date);
        }
        grid.appendChild(cell);
      }
    }

    function selectDate(dateStr: string, dateObj: Date) {
      selectedDate = dateStr;
      selectedTime = null;
      setFormData(prev => ({ ...prev, selectedDate: dateStr, selectedTime: '' }));
      renderCal();
      const days = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
      const formatted = days[dateObj.getDay()] + ', ' + dateObj.getDate() + ' ' + MONTHS[dateObj.getMonth()] + ' ' + dateObj.getFullYear();
      const display = document.getElementById('selected-date-display');
      const dateText = document.getElementById('selected-date-text');
      if (display) display.style.display = 'flex';
      if (dateText) dateText.textContent = formatted;
      const wrap = document.getElementById('time-slots-wrap');
      const slotsEl = document.getElementById('time-slots');
      if (!slotsEl || !wrap) return;
      slotsEl.innerHTML = '';
      TIMES.forEach(t => {
        const btn = document.createElement('button');
        btn.textContent = t;
        btn.style.cssText = 'padding:8px 4px;border:0.5px solid #E5E7EB;border-radius:8px;background:#FFFFFF;color:#374151;font-size:12px;cursor:pointer;font-family:inherit;transition:all .15s;';
        btn.onmouseenter = function () { if (selectedTime !== t) (this as HTMLElement).style.borderColor = '#E8601C'; };
        btn.onmouseleave = function () { if (selectedTime !== t) (this as HTMLElement).style.borderColor = '#E5E7EB'; };
        btn.onclick = () => selectTime(t, btn);
        slotsEl.appendChild(btn);
      });
      wrap.style.display = 'block';
      checkReadyToSubmit();
    }

    function selectTime(t: string, el: HTMLButtonElement) {
      selectedTime = t;
      setFormData(prev => ({ ...prev, selectedTime: t }));
      const slotsEl = document.getElementById('time-slots');
      if (slotsEl) {
        slotsEl.querySelectorAll('button').forEach(b => {
          (b as HTMLElement).style.background = '#FFFFFF';
          (b as HTMLElement).style.color = '#374151';
          (b as HTMLElement).style.borderColor = '#E5E7EB';
          (b as HTMLElement).style.fontWeight = '400';
        });
      }
      el.style.background = '#E8601C'; el.style.color = '#fff'; el.style.borderColor = '#E8601C'; el.style.fontWeight = '600';
      checkReadyToSubmit();
    }

    function checkReadyToSubmit() {
      const btn = document.getElementById('request-btn');
      if (!btn) return;
      if (selectedDate && selectedTime) {
        btn.style.opacity = '1'; btn.style.pointerEvents = 'auto';
      } else {
        btn.style.opacity = '0.4'; btn.style.pointerEvents = 'none';
      }
    }

    demoWin().__goStep = goStep;
    demoWin().__calNav = calNav;
    demoWin().__selectPill = (el: HTMLElement, gid: string) => {
      document.getElementById(gid)?.querySelectorAll('.pill').forEach(p => p.classList.remove('active'));
      el.classList.add('active');
    };
    demoWin().__toggleFeature = (el: HTMLElement) => el.classList.toggle('selected');
  }, []);

  const [navOpen, setNavOpen] = useState(false);
  useEffect(() => {
    if (!navOpen) return;
    const close = () => setNavOpen(false);
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setNavOpen(false); };
    document.addEventListener('click', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('click', close); document.removeEventListener('keydown', esc); };
  }, [navOpen]);

  // Scroll reveal for the band and the footer wordmark. Anything already on screen is shown at once (no flash);
  // the rest rises in as it scrolls into view. Off when the visitor asks for reduced motion.
  useEffect(() => {
    const root = document.documentElement;
    if (!('IntersectionObserver' in window) || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const els = Array.from(document.querySelectorAll<HTMLElement>('.reveal'));
    els.forEach((el) => { if (el.getBoundingClientRect().top < window.innerHeight) el.classList.add('in'); });
    root.classList.add('bd-motion');
    const io = new IntersectionObserver((entries) => entries.forEach((e) => {
      if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
    }), { rootMargin: '0px 0px -8% 0px' });
    els.forEach((el) => { if (!el.classList.contains('in')) io.observe(el); });
    return () => { io.disconnect(); root.classList.remove('bd-motion'); };
  }, []);

  // Trial360 OS as a whole: the four live modules, the shared foundation, and the roadmap (matches /trial360.html).
  const features = [
    { title: 'TMF360', sub: 'Trial master file and inspection readiness', d: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z' },
    { title: 'Site360', sub: 'Investigator site file and site workflows', d: 'M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Z M12 8v8 M8 12h8' },
    { title: 'Participant360', sub: 'Study portal and diaries for participants', d: 'M12 11.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z M5 20c0-3.9 3.1-6.5 7-6.5s7 2.6 7 6.5' },
    { title: 'TrialFinder360', sub: 'Plain-language search of recruiting trials', d: 'M10.5 16.5a6 6 0 1 0 0-12 6 6 0 0 0 0 12Z M15 15l5 5' },
    { title: 'Trinity AI', sub: 'AI that classifies, checks and summarises', d: 'M12 3l1.9 4.6L18.5 9.5l-4.6 1.9L12 16l-1.9-4.6L5.5 9.5l4.6-1.9L12 3zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8L19 15z' },
    { title: 'Part 11 foundation', sub: 'One audit trail, e-signatures and access control', d: 'M12 3 4.5 6v5.5c0 4.6 3.2 8.4 7.5 9.5 4.3-1.1 7.5-4.9 7.5-9.5V6L12 3Z M8.8 12.2l2.2 2.2 4.3-4.6' },
    { title: 'Sponsor, CRO and sites together', sub: 'Roles and access across organisations', d: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6 M16 4.5a3.3 3.3 0 0 1 0 6.4 M18 14c2 .6 3.5 2.6 3.5 5.5' },
    { title: 'Roadmap and timing', sub: 'CTMS, data capture, eConsent, budgets and more', d: 'M4 19h16 M7 15l3-4 3 2 4-6' },
  ];

  // Links to /index.html#… are to the static marketing page in /public: they must be full page loads, not
  // client-side Next.js navigation, so they stay plain <a> elements.
  /* eslint-disable @next/next/no-html-link-for-pages */
  return (
    <>
      <link rel="stylesheet" href="/fonts/fonts.css" />
      <style>{`
        *{box-sizing:border-box;margin:0;padding:0;}
        :root{--orange:#E8601C;--orange-light:#FDF3EC;--orange-dark:#B8440F;--btn:#D2511A;--navy:#1F2B4D;--navy-2:#18233F;--green:#10B981;--green-light:#ECFDF5;
          --text:#1F2B4D;--text-sec:#4A5370;--text-muted:#6B7390;--bg:#FFFFFF;--bg-sec:#F6F7FB;--bg-tert:#EEF0F5;--border:#E3E5EC;}
        html{scroll-behavior:smooth;}
        body{font-family:'Reddit Sans',system-ui,-apple-system,'Segoe UI',sans-serif;background:var(--bg);color:var(--text);font-size:15px;line-height:1.55;-webkit-font-smoothing:antialiased;overflow-x:hidden;}
        a{color:inherit;text-decoration:none;}
        @keyframes fadeUp{from{opacity:0;transform:translateY(18px)}to{opacity:1;transform:translateY(0)}}
        @keyframes slideInRight{from{opacity:0;transform:translateX(28px)}to{opacity:1;transform:translateX(0)}}
        @keyframes slideOutLeft{from{opacity:1;transform:translateX(0)}to{opacity:0;transform:translateX(-28px)}}
        @keyframes slideInLeft{from{opacity:0;transform:translateX(-28px)}to{opacity:1;transform:translateX(0)}}
        @keyframes slideOutRight{from{opacity:1;transform:translateX(0)}to{opacity:0;transform:translateX(28px)}}
        @keyframes popIn{0%{transform:scale(0.82);opacity:0}65%{transform:scale(1.07)}100%{transform:scale(1);opacity:1}}
        @keyframes checkDraw{from{stroke-dashoffset:40}to{stroke-dashoffset:0}}
        @keyframes floatY{0%,100%{transform:translateY(0)}50%{transform:translateY(-7px)}}
        @keyframes fcardIn{from{opacity:0;transform:translateY(18px) scale(.96)}to{opacity:1;transform:none}}
        .wrap{max-width:1300px;margin:0 auto;padding:0 40px;}

        /* header: the same floating liquid-glass bar as the homepage */
        .site-header{position:sticky;top:0;z-index:50;padding:12px 0 0;margin-bottom:-80px;pointer-events:none;}
        .site-header .wrap{max-width:1440px;padding:0 20px;}
        .site-nav{pointer-events:auto;position:relative;display:flex;align-items:center;justify-content:space-between;gap:28px;height:68px;padding:0 14px 0 32px;border-radius:999px;
          box-shadow:0 0 0 1px rgba(31,43,77,.05),0 18px 40px -18px rgba(31,43,77,.32),0 3px 10px -4px rgba(31,43,77,.10);}
        .site-nav::before,.nav-menu::before{content:'';position:absolute;inset:0;z-index:0;pointer-events:none;border-radius:inherit;
          background:radial-gradient(120% 140% at 18% -40%,rgba(255,255,255,.55),rgba(255,255,255,0) 50%),linear-gradient(135deg,rgba(255,255,255,.62) 0%,rgba(255,255,255,.42) 48%,rgba(255,255,255,.56) 100%);
          -webkit-backdrop-filter:blur(10px) saturate(1.8);backdrop-filter:blur(10px) saturate(1.8);
          box-shadow:inset 0 1px 1px rgba(255,255,255,.95),inset 0 -1px 1px rgba(255,255,255,.45),inset 0 0 14px rgba(255,255,255,.22);}
        .site-nav::after,.nav-menu::after{content:'';position:absolute;inset:0;pointer-events:none;border-radius:inherit;padding:1.2px;
          background:linear-gradient(135deg,rgba(255,255,255,.95),rgba(255,255,255,.08) 40%,rgba(255,255,255,.08) 60%,rgba(255,255,255,.95));
          -webkit-mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);-webkit-mask-composite:xor;mask:linear-gradient(#000 0 0) content-box exclude,linear-gradient(#000 0 0);}
        .site-nav>*{position:relative;z-index:1;}
        .brand{display:flex;align-items:center;gap:10px;flex:none;}
        .brand img{width:32px;height:auto;display:block;}
        .brand span{font-weight:700;font-size:21px;letter-spacing:-0.02em;color:var(--navy);white-space:nowrap;}
        .brand span b{color:#F1590F;font-weight:700;}
        .nav-links{display:flex;align-items:center;gap:30px;margin-left:auto;}
        .nav-links>a,.nav-drop>button{font:inherit;font-size:15px;font-weight:500;color:var(--navy);display:inline-flex;align-items:center;gap:6px;padding:8px 0;white-space:nowrap;background:none;border:0;cursor:pointer;}
        .nav-links>a:hover,.nav-drop>button:hover{color:var(--btn);}
        .nav-drop{position:relative;}
        .nav-drop svg{transition:transform .2s;}
        .nav-drop.open svg{transform:rotate(180deg);}
        .nav-menu{position:absolute;top:calc(100% + 18px);left:-22px;min-width:248px;padding:8px;border-radius:22px;isolation:isolate;box-shadow:0 24px 48px -20px rgba(31,43,77,.38);
          opacity:0;visibility:hidden;transform:translateY(-8px) scale(.97);transform-origin:24% 0;transition:opacity .22s,transform .32s cubic-bezier(.2,.9,.25,1.15),visibility 0s linear .32s;}
        .nav-drop.open .nav-menu,.nav-menu:focus-within{opacity:1;visibility:visible;transform:none;transition:opacity .22s,transform .32s cubic-bezier(.2,.9,.25,1.15),visibility 0s;}
        .nav-menu a{position:relative;z-index:1;display:block;padding:11px 16px;border-radius:14px;font-size:14.5px;font-weight:500;color:var(--navy);}
        .nav-menu a:hover{background:rgba(255,255,255,.7);color:var(--btn);}
        .nav-actions{display:flex;align-items:center;gap:10px;flex:none;}
        .pill-btn{display:inline-flex;align-items:center;justify-content:center;gap:10px;height:46px;padding:0 24px;border-radius:999px;font-weight:600;font-size:15px;border:2px solid transparent;white-space:nowrap;transition:background .15s,transform .12s;}
        .pill-btn.solid{background:var(--btn);color:#fff;box-shadow:0 10px 22px -12px rgba(210,81,26,.8);}
        .pill-btn.solid:hover{background:var(--orange-dark);}
        .pill-btn.line{background:#fff;color:var(--navy);border-color:var(--btn);}
        .pill-btn.line:hover{background:var(--orange-light);}
        @media (max-width:1240px){.nav-links{gap:20px;}}
        @media (max-width:1100px){.nav-actions .line{display:none;}}
        @media (max-width:960px){.nav-links{display:none;}}

        /* hero */
        .hero{position:relative;min-height:320px;display:flex;align-items:flex-end;justify-content:center;text-align:center;color:#fff;padding:128px 16px 52px;
          overflow:hidden;isolation:isolate;background:var(--navy-2);}
        /* photo on its own layer: a slow zoom-out on load, then a gentle drift */
        .hero-bg{position:absolute;inset:-4%;z-index:-2;background:url('/images/contact/hero.webp') center/cover no-repeat;
          animation:heroZoom 2.4s cubic-bezier(.2,.7,.2,1) both,heroDrift 22s ease-in-out 2.4s infinite alternate;}
        .hero::after{content:'';position:absolute;inset:0;z-index:-1;background:linear-gradient(180deg,rgba(24,35,63,.55),rgba(24,35,63,.84));}
        .hero h1{color:#fff;font-size:clamp(34px,4.6vw,56px);font-weight:700;line-height:1.06;letter-spacing:-0.02em;animation:riseIn .8s cubic-bezier(.2,.8,.2,1) .15s both;}
        .hero p{margin:12px auto 0;max-width:620px;font-size:17px;color:#E4E8F2;animation:riseIn .8s cubic-bezier(.2,.8,.2,1) .3s both;}
        @keyframes heroZoom{from{transform:scale(1.12);filter:blur(3px)}to{transform:scale(1);filter:blur(0)}}
        @keyframes heroDrift{from{transform:scale(1) translate3d(0,0,0)}to{transform:scale(1.05) translate3d(-1.5%,-1%,0)}}
        @keyframes riseIn{from{opacity:0;transform:translateY(22px);filter:blur(4px)}to{opacity:1;transform:none;filter:blur(0)}}
        @keyframes blobDrift{0%{transform:translate3d(0,0,0) scale(1)}50%{transform:translate3d(3%,-4%,0) scale(1.06)}100%{transform:translate3d(-2%,3%,0) scale(.97)}}
        @keyframes panelIn{from{opacity:0;transform:translateX(36px) scale(.98)}to{opacity:1;transform:none}}
        @keyframes shimmer{from{background-position:-200% 0}to{background-position:200% 0}}
        @keyframes iconWiggle{0%,100%{transform:rotate(0) scale(1)}30%{transform:rotate(-10deg) scale(1.1)}60%{transform:rotate(6deg) scale(1.08)}}
        @keyframes glowMove{0%{background-position:100% 100%,0 0}100%{background-position:60% 40%,0 0}}
        /* scroll reveal (band, footer wordmark): hidden only once the page script runs, so it never stays hidden */
        .bd-motion .reveal{opacity:0;transform:translateY(32px);transition:opacity .8s cubic-bezier(.2,.8,.2,1),transform .8s cubic-bezier(.2,.8,.2,1);}
        .bd-motion .reveal.in{opacity:1;transform:none;}

        /* main: features on the left, booking card on the right */
        .book{position:relative;padding:56px 0 72px;overflow:hidden;isolation:isolate;}
        .book::before{content:'';position:absolute;z-index:-1;inset:-80px 0;pointer-events:none;
          background:radial-gradient(420px 260px at 10% 30%,rgba(241,89,15,.16),transparent 70%),radial-gradient(420px 280px at 92% 80%,rgba(124,140,232,.20),transparent 70%),
            radial-gradient(300px 220px at 22% 62%,rgba(241,89,15,.20),transparent 70%),radial-gradient(320px 240px at 40% 88%,rgba(124,140,232,.24),transparent 70%);
          animation:blobDrift 18s ease-in-out infinite alternate;will-change:transform;}
        .kicker{animation:riseIn .7s cubic-bezier(.2,.8,.2,1) both;}
        .main-grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.08fr);gap:40px;align-items:start;}
        .kicker{font-size:12.5px;font-weight:700;letter-spacing:.22em;color:var(--orange);text-transform:uppercase;}
        .left-title{font-size:clamp(28px,2.8vw,38px);font-weight:700;line-height:1.12;letter-spacing:-0.02em;color:var(--navy);margin-top:8px;animation:fadeUp .5s ease both;}
        .left-sub{font-size:16px;color:var(--text-sec);line-height:1.6;margin:12px 0 24px;animation:fadeUp .5s ease .1s both;}
        .feature-list{display:grid;grid-template-columns:1fr 1fr;gap:12px;}
        /* feature cards: clear liquid glass (like the homepage agent tiles). The orange/blue glows behind show through. */
        .fcard{position:relative;isolation:isolate;overflow:hidden;display:flex;align-items:flex-start;gap:12px;padding:15px 16px;border-radius:18px;cursor:pointer;
          background:linear-gradient(150deg,rgba(255,255,255,.62) 0%,rgba(255,255,255,.28) 50%,rgba(255,255,255,.46) 100%);
          -webkit-backdrop-filter:blur(14px) saturate(1.7);backdrop-filter:blur(14px) saturate(1.7);
          box-shadow:inset 0 0 0 1px rgba(31,43,77,.07),inset 0 0 16px rgba(31,43,77,.05),inset 0 -6px 12px -8px rgba(31,43,77,.14),inset 0 2px 1px -1px #fff,
            0 16px 32px -22px rgba(31,43,77,.42),0 6px 14px -10px rgba(31,43,77,.14);
          transition:transform .3s cubic-bezier(.2,.8,.2,1),box-shadow .3s,background .3s;}
        /* curved top glint */
        .fcard::before{content:'';position:absolute;left:6px;right:6px;top:3px;height:46%;z-index:-1;pointer-events:none;border-radius:14px 14px 50% 50% / 14px 14px 100% 100%;
          background:linear-gradient(180deg,rgba(255,255,255,.7) 0%,rgba(255,255,255,.12) 60%,rgba(255,255,255,0) 100%);}
        /* bright rim + the light sweep on hover share ::after: the rim is the masked border, the sweep its moving background */
        .fcard::after{content:'';position:absolute;inset:0;pointer-events:none;border-radius:inherit;padding:1.3px;
          background:linear-gradient(140deg,#fff 0%,rgba(255,255,255,.45) 24%,rgba(255,255,255,0) 50%,rgba(255,255,255,.2) 72%,rgba(255,255,255,.95) 100%);
          -webkit-mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);-webkit-mask-composite:xor;
          mask:linear-gradient(#000 0 0) content-box exclude,linear-gradient(#000 0 0);}
        .fcard>div{position:relative;z-index:1;}
        .fcard .sweep{position:absolute;inset:0;z-index:0;pointer-events:none;transform:translateX(-120%);
          background:linear-gradient(105deg,transparent 30%,rgba(255,255,255,.7) 48%,transparent 66%);transition:transform .8s cubic-bezier(.2,.8,.2,1);}
        .fcard:hover .sweep{transform:translateX(120%);}
        .fcard:hover{transform:translateY(-4px);box-shadow:inset 0 0 0 1px rgba(31,43,77,.07),inset 0 0 16px rgba(31,43,77,.05),inset 0 -6px 12px -8px rgba(31,43,77,.14),
          inset 0 2px 1px -1px #fff,0 24px 40px -22px rgba(31,43,77,.5),0 8px 18px -10px rgba(232,96,28,.22);}
        .fcard:hover .ficon{animation:iconWiggle .55s ease;}
        .fcard:active{transform:translateY(-1px) scale(.985);}
        /* selected: warm orange tint inside the glass and an orange edge */
        .fcard.selected{background:linear-gradient(150deg,rgba(255,241,232,.72) 0%,rgba(255,255,255,.3) 52%,rgba(255,232,216,.55) 100%);
          box-shadow:inset 0 0 0 1.5px rgba(232,96,28,.5),inset 0 0 18px rgba(232,96,28,.08),inset 0 -6px 12px -8px rgba(184,68,15,.18),inset 0 2px 1px -1px #fff,
            0 16px 32px -22px rgba(31,43,77,.42),0 8px 18px -12px rgba(232,96,28,.3);}
        /* icon: a small glass bead */
        .ficon{width:38px;height:38px;border-radius:12px;display:grid;place-items:center;flex-shrink:0;transition:transform .2s;
          background:linear-gradient(160deg,rgba(255,255,255,.85),rgba(253,232,218,.7));box-shadow:inset 0 1px 0 #fff,inset 0 -2px 4px rgba(184,68,15,.12),0 4px 10px -6px rgba(184,68,15,.4);}
        .fcard.selected .ficon{background:linear-gradient(160deg,#F7802F 0%,#D2511A 100%);box-shadow:inset 0 1px 0 rgba(255,255,255,.55),inset 0 -2px 4px rgba(0,0,0,.15),0 6px 14px -6px rgba(210,81,26,.7);}
        .fcard.selected .ficon svg{stroke:#fff;}
        .fcard-title{font-size:14.5px;font-weight:600;color:var(--navy);line-height:1.3;}
        .fcard-sub{font-size:13px;color:var(--text-muted);margin-top:2px;}
        .pick-hint{font-size:12.5px;color:var(--text-muted);margin:10px 0 0;}
        .standards{margin-top:26px;}
        .standards-title{font-size:12.5px;font-weight:700;letter-spacing:.2em;text-transform:uppercase;color:var(--orange);}
        .badges{margin-top:12px;display:flex;gap:8px;flex-wrap:wrap;}
        /* small liquid-glass pills, like the feature cards */
        .badge{display:inline-flex;align-items:center;gap:6px;font-size:12.5px;padding:6px 12px;border-radius:999px;font-weight:600;color:var(--navy);cursor:default;
          background:linear-gradient(150deg,rgba(255,255,255,.7),rgba(255,255,255,.35));-webkit-backdrop-filter:blur(10px) saturate(1.6);backdrop-filter:blur(10px) saturate(1.6);
          box-shadow:inset 0 0 0 1px rgba(31,43,77,.08),inset 0 2px 1px -1px #fff,inset 0 -3px 6px -4px rgba(31,43,77,.14),0 6px 14px -10px rgba(31,43,77,.35);
          transition:transform .2s,box-shadow .2s;}
        .badge:hover{transform:translateY(-2px);box-shadow:inset 0 0 0 1px rgba(232,96,28,.35),inset 0 2px 1px -1px #fff,0 10px 18px -10px rgba(232,96,28,.35);}
        .standards-note{margin-top:12px;font-size:12.5px;line-height:1.5;color:var(--text-muted);max-width:560px;}
        .standards-note a{color:var(--btn);font-weight:600;}

        .right-panel{position:sticky;top:96px;border-radius:24px;background:#fff;padding:30px 30px 28px;display:flex;flex-direction:column;
          box-shadow:0 0 0 1px rgba(31,43,77,.06),0 30px 60px -30px rgba(31,43,77,.42);animation:panelIn .9s cubic-bezier(.2,.8,.2,1) .25s both;}
        .progress-bar-wrap{height:4px;background:var(--bg-tert);border-radius:4px;overflow:hidden;margin-bottom:20px;}
        .progress-bar{height:100%;background:linear-gradient(90deg,var(--btn) 0%,#F7802F 40%,#FFC08F 50%,#F7802F 60%,var(--btn) 100%);background-size:200% 100%;width:33%;transition:width .55s cubic-bezier(.4,0,.2,1);animation:shimmer 2.8s linear infinite;}
        .step-indicators{display:flex;align-items:center;margin-bottom:24px;}
        .ind-item{display:flex;align-items:center;gap:8px;}
        .ind-circle{width:26px;height:26px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:700;transition:all .3s;flex-shrink:0;}
        .ind-label{font-size:13px;font-weight:600;transition:color .3s;}
        .ind-line{flex:1;height:2px;background:var(--border);margin:0 10px;border-radius:2px;overflow:hidden;}
        .ind-line-fill{height:100%;background:var(--orange);width:0;transition:width .5s .1s;}
        .step{display:none;flex-direction:column;gap:14px;flex:1;animation:slideInRight .3s ease;}
        .step.active{display:flex;}
        label.lbl{font-size:13px;font-weight:600;color:var(--text-sec);display:block;margin-bottom:6px;}
        .field{width:100%;font-size:15px;padding:12px 14px;border:1.5px solid #D9DDE7;border-radius:14px;background:#fff;color:var(--text);outline:none;transition:border-color .2s,box-shadow .2s;font-family:inherit;}
        .field::placeholder{color:#8A90A6;}
        .field:focus{border-color:var(--orange);box-shadow:0 0 0 4px rgba(232,96,28,.14);}
        textarea.field{resize:vertical;min-height:96px;}
        .field-row{display:grid;grid-template-columns:1fr 1fr;gap:12px;}
        .pill-group{display:flex;flex-wrap:wrap;gap:8px;}
        .pill{font-size:13.5px;font-weight:500;padding:7px 15px;border-radius:999px;border:1.5px solid var(--border);background:#fff;color:var(--text-sec);cursor:pointer;transition:all .2s;user-select:none;}
        .pill:hover{border-color:var(--orange);color:var(--orange-dark);}
        .pill.active{background:var(--orange-light);border-color:var(--orange);color:var(--orange-dark);animation:popIn .22s ease;}
        .btn-primary{width:100%;height:52px;background:var(--btn);color:#fff;border:none;border-radius:999px;font-size:15.5px;font-weight:600;cursor:pointer;transition:all .2s;font-family:inherit;
          display:flex;align-items:center;justify-content:center;gap:8px;box-shadow:0 12px 24px -14px rgba(210,81,26,.85);margin-top:4px;}
        .btn-primary:hover{background:var(--orange-dark);transform:translateY(-2px);box-shadow:0 16px 28px -14px rgba(210,81,26,.9);}
        .btn-primary svg{transition:transform .25s cubic-bezier(.2,.8,.2,1);}
        .btn-primary:hover svg{transform:translateX(4px);}
        .btn-back svg{transition:transform .25s;}
        .btn-back:hover svg{transform:translateX(-3px);}
        .pill-btn:hover{transform:translateY(-1px);}
        .btn-primary:active{transform:scale(0.98);}
        .btn-back{background:none;border:none;font-size:13.5px;font-weight:600;color:var(--text-muted);cursor:pointer;display:flex;align-items:center;gap:6px;padding:0;transition:color .15s;font-family:inherit;align-self:flex-start;}
        .btn-back:hover{color:var(--orange);}
        .step-label{font-size:20px;font-weight:700;color:var(--navy);letter-spacing:-0.01em;}
        .success-wrap{display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;gap:18px;flex:1;padding:24px 0;}
        .success-circle{width:72px;height:72px;border-radius:50%;background:var(--green-light);display:flex;align-items:center;justify-content:center;animation:popIn .4s ease,floatY 3s ease .5s infinite;}
        .success-title{font-size:22px;font-weight:700;color:var(--navy);}
        .success-sub{font-size:15px;color:var(--text-sec);max-width:340px;line-height:1.6;margin:6px auto 0;}
        .next-steps{background:var(--bg-sec);border-radius:16px;padding:16px 20px;text-align:left;width:100%;max-width:340px;box-shadow:inset 0 0 0 1px var(--border);}
        .ns-title{font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--text-muted);margin-bottom:12px;}
        .ns-item{display:flex;align-items:center;gap:10px;font-size:14px;color:var(--text-sec);margin-bottom:10px;}
        .ns-item:last-child{margin-bottom:0;}

        /* band + footer: same as the homepage and contact page */
        .band{position:relative;overflow:hidden;color:#fff;background:radial-gradient(60% 140% at 100% 100%,rgba(241,89,15,.32),transparent 60%),linear-gradient(120deg,#1C2748 0%,#25335E 100%);
          background-size:160% 160%,100% 100%;animation:glowMove 9s ease-in-out infinite alternate;}
        .band .ghost{transition:background .2s,transform .2s;}
        .band .ghost:hover{transform:translateY(-2px);}
        .band .wrap{display:flex;align-items:center;justify-content:space-between;gap:28px;padding-top:34px;padding-bottom:34px;}
        .band h2{color:#fff;font-size:clamp(22px,2.4vw,30px);line-height:1.2;letter-spacing:-0.02em;}
        .band p{color:#D3D8E6;margin-top:6px;}
        .band .ghost{display:inline-flex;align-items:center;height:50px;padding:0 26px;border-radius:999px;border:2px solid rgba(255,255,255,.6);color:#fff;font-weight:600;flex:none;background:rgba(255,255,255,.08);}
        .band .ghost:hover{background:rgba(255,255,255,.18);}
        footer{padding-top:48px;}
        .foot-grid{display:grid;grid-template-columns:1.4fr repeat(3,1fr);}
        .foot-grid>div{padding:4px 28px;}
        .foot-grid>div+div{border-left:1px solid var(--border);}
        .foot-grid>div:first-child{padding-left:0;}
        .foot-brand p{font-size:15px;color:var(--text-sec);margin-top:14px;max-width:260px;line-height:1.55;}
        .foot-col h5{font-size:16px;font-weight:700;color:var(--navy);margin-bottom:12px;}
        .foot-col a{display:block;font-size:15.5px;color:var(--text-sec);line-height:1.6;padding:3px 0;}
        .foot-col a:hover{color:var(--btn);}
        .foot-mark{margin-top:56px;overflow:hidden;background:radial-gradient(ellipse 50% 90% at 85% 0%,rgba(241,89,15,.22),transparent 70%),linear-gradient(120deg,#1C2748 0%,#25335E 100%);}
        .foot-mark .wrap{padding-top:clamp(28px,4vw,56px);padding-bottom:clamp(24px,3vw,44px);}
        .foot-word{display:flex;align-items:center;justify-content:center;font-weight:700;color:#fff;white-space:nowrap;font-size:min(200px,calc((100vw - 80px) / 5.95));line-height:.9;letter-spacing:-0.04em;}
        .foot-word img{height:.8em;width:auto;margin-right:.14em;flex:none;}
        .foot-word b{color:#F1590F;}
        .foot-rule{height:1px;margin-top:clamp(20px,2.6vw,36px);background:rgba(255,255,255,.22);}
        .foot-copy{padding-top:16px;font-size:13px;color:#C3CCE0;text-align:center;}

        @media (max-width:1100px){
          .main-grid{grid-template-columns:1fr;}
          .right-panel{position:static;}
          .band .wrap{flex-direction:column;align-items:flex-start;}
        }
        @media (max-width:640px){
          .wrap{padding:0 16px;}
          .site-header{padding-top:8px;margin-bottom:-72px;}
          .site-header .wrap{padding:0 10px;}
          .site-nav{height:60px;padding:0 8px 0 18px;}
          .pill-btn{height:42px;padding:0 18px;font-size:14px;}
          .hero{min-height:260px;padding-top:108px;padding-bottom:36px;}
          .hero p{font-size:15.5px;}
          .book{padding-top:40px;}
          .feature-list{grid-template-columns:1fr;}
          .right-panel{padding:22px 18px;}
          .field-row{grid-template-columns:1fr;}
          .ind-label{display:none;}
          .foot-grid{grid-template-columns:1fr 1fr;row-gap:24px;}
          .foot-grid>div{padding:0 12px;}
          .foot-grid>div:first-child{grid-column:1 / -1;padding:0;}
          .foot-grid>div:nth-child(2),.foot-grid>div:nth-child(4){border-left:0;padding-left:0;}
          .foot-word{font-size:calc((100vw - 32px) / 5.95);}
        }
        @media (prefers-reduced-motion:reduce){*{animation:none !important;transition:none !important;}html{scroll-behavior:auto;}}
      `}</style>

      <header className="site-header">
        <div className="wrap">
          <nav className="site-nav" aria-label="Main">
            <Link href="/" className="brand"><img src="/images/home/logo-mark.png" width={157} height={139} alt="" /><span>Trial360 <b>OS</b></span></Link>
            <div className="nav-links">
              <a href="/index.html#mission">Our mission</a>
              <div className={`nav-drop${navOpen ? ' open' : ''}`}>
                <button type="button" aria-expanded={navOpen} aria-haspopup="true" onClick={(e) => { e.stopPropagation(); setNavOpen((o) => !o); }}>
                  Platform
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4"><path d="m6 9 6 6 6-6" /></svg>
                </button>
                <div className="nav-menu">
                  <a href="/trial360.html">Platform overview</a>
                  <a href="/index.html#product">In the product</a>
                  <a href="/index.html#lifecycle">Trial lifecycle</a>
                  <a href="/index.html#compliance">Security &amp; compliance</a>
                </div>
              </div>
              <a href="/trialfinder360.html">Find a Clinical Trial</a>
              <a href="/index.html#academy">Research Academy</a>
              <Link href="/blog">Blog</Link>
            </div>
            <div className="nav-actions">
              <a href="/contact.html" className="pill-btn line">Talk to sales</a>
              <a href="/book-demo" className="pill-btn solid" aria-current="page">Request access</a>
            </div>
          </nav>
        </div>
      </header>

      <main>
        <section className="hero">
          <div className="hero-bg" aria-hidden="true"></div>
          <div>
            <h1>Book your personalised demo</h1>
            <p>A 1-hour session tailored to your trial. We&apos;ll show you exactly what Trial360 OS can do for your team.</p>
          </div>
        </section>

        <section className="book">
          <div className="wrap main-grid">
            <div>
              <p className="kicker">What you&apos;ll see</p>
              <h2 className="left-title">One platform, shown around your trial</h2>
              <p className="left-sub">Pick the parts of Trial360 OS that matter most to you and we&apos;ll spend the session on them.</p>
              <div className="feature-list">
                {features.map((f, i) => (
                  <div key={f.title} className="fcard selected" role="button" tabIndex={0} aria-pressed="true"
                    onClick={(e) => { demoWin().__toggleFeature(e.currentTarget); e.currentTarget.setAttribute('aria-pressed', String(e.currentTarget.classList.contains('selected'))); }}
                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); (e.currentTarget as HTMLElement).click(); } }}
                    style={{ animation: `fcardIn .6s cubic-bezier(.2,.8,.2,1) ${.2 + i * .07}s backwards` }}>
                    <span className="sweep" aria-hidden="true"></span>
                    <div className="ficon">
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#E8601C" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={f.d} /></svg>
                    </div>
                    <div><div className="fcard-title">{f.title}</div><div className="fcard-sub">{f.sub}</div></div>
                  </div>
                ))}
              </div>
              <p className="pick-hint">Tap a card to leave it out of your session.</p>
              {/* From docs/trust/standards-alignment.md: what the platform supports. Support, not certification. */}
              <div className="standards">
                <p className="standards-title">Built to support</p>
                <div className="badges">
                  {[
                    ['21 CFR Part 11', 'FDA electronic records and signatures'],
                    ['EU GMP Annex 11', 'Computerised systems'],
                    ['ALCOA+', 'Data integrity principles'],
                    ['ICH E6(R3)', 'Good Clinical Practice'],
                    ['EU CTR 536/2014', 'EU Clinical Trials Regulation, 25-year retention'],
                    ['ISO 14155', 'Medical device clinical investigations'],
                    ['EU MDR 2017/745', 'Medical device clinical investigations'],
                    ['eTMF EMS v1.0.2', 'eTMF Exchange Mechanism Standard'],
                    ['GAMP 5 / FDA CSA', 'Risk-based validation approach'],
                    ['GDPR', 'Privacy controls; DPA available'],
                    ['HIPAA', 'Privacy controls; BAA on request'],
                  ].map(([name, what], i) => (
                    <span key={name} className="badge" title={what} style={{ animation: `fcardIn .5s cubic-bezier(.2,.8,.2,1) ${.5 + i * .04}s backwards` }}>
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#E8601C" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
                      {name}
                    </span>
                  ))}
                </div>
                <p className="standards-note">Support for these standards, not a certification: compliance also depends on your own SOPs and validation. <Link href="/trust">See the details in the Trust Center</Link>.</p>
              </div>
            </div>

            <div className="right-panel">
              <div className="progress-bar-wrap"><div className="progress-bar" id="progress-bar"></div></div>
              <div className="step-indicators">
                <div className="ind-item" id="ind-0">
                  <div className="ind-circle" style={{ background: 'var(--orange)', color: '#fff' }}>1</div>
                  <span className="ind-label" style={{ color: 'var(--orange)' }}>About you</span>
                </div>
                <div className="ind-line"><div className="ind-line-fill" id="line-0"></div></div>
                <div className="ind-item" id="ind-1">
                  <div className="ind-circle" style={{ background: 'var(--bg-tert)', border: '0.5px solid var(--border)', color: 'var(--text-muted)' }}>2</div>
                  <span className="ind-label" style={{ color: 'var(--text-muted)' }}>Your trial</span>
                </div>
                <div className="ind-line"><div className="ind-line-fill" id="line-1"></div></div>
                <div className="ind-item" id="ind-2">
                  <div className="ind-circle" style={{ background: 'var(--bg-tert)', border: '0.5px solid var(--border)', color: 'var(--text-muted)' }}>3</div>
                  <span className="ind-label" style={{ color: 'var(--text-muted)' }}>Schedule</span>
                </div>
              </div>

              {/* STEP 0 */}
              <div className="step active" id="step-0">
                <p className="step-label">Tell us about yourself</p>
                <div className="field-row">
                  <div><label className="lbl" htmlFor="demo-name">Full name <span style={{ color: 'var(--orange)' }}>*</span></label><input id="demo-name" className="field" required aria-invalid={!!fieldErrors.fullName} placeholder="Jane Smith" value={formData.fullName} onChange={e => { setFormData(p => ({...p, fullName: e.target.value})); setFieldErrors(f => ({ ...f, fullName: undefined })); }} style={fieldErrors.fullName ? { borderColor: '#EF4444' } : undefined}/>{fieldErrors.fullName && <div role="alert" style={{ fontSize: '12.5px', color: '#B42318', marginTop: '5px' }}>{fieldErrors.fullName}</div>}</div>
                  <div><label className="lbl" htmlFor="demo-email">Email (work or Gmail) <span style={{ color: 'var(--orange)' }}>*</span></label><input id="demo-email" className="field" type="email" required aria-invalid={!!fieldErrors.email} placeholder="jane@company.com" value={formData.email} onChange={e => { setFormData(p => ({...p, email: e.target.value})); setFieldErrors(f => ({ ...f, email: undefined })); }} style={fieldErrors.email ? { borderColor: '#EF4444' } : undefined}/>{fieldErrors.email && <div role="alert" style={{ fontSize: '12.5px', color: '#B42318', marginTop: '5px' }}>{fieldErrors.email}</div>}</div>
                  <div aria-hidden="true" style={{ position: 'absolute', left: '-10000px', width: '1px', height: '1px', overflow: 'hidden' }}>
                    <label>Website<input type="text" name="website" tabIndex={-1} autoComplete="off" value={honeypot} onChange={e => setHoneypot(e.target.value)} /></label>
                  </div>
                </div>
                <div><label className="lbl" htmlFor="demo-org">Organisation <span style={{ color: 'var(--orange)' }}>*</span></label><input id="demo-org" className="field" required aria-invalid={!!fieldErrors.organisation} placeholder="e.g. Trial360 OS" value={formData.organisation} onChange={e => { setFormData(p => ({...p, organisation: e.target.value})); setFieldErrors(f => ({ ...f, organisation: undefined })); }} style={fieldErrors.organisation ? { borderColor: '#EF4444' } : undefined}/>{fieldErrors.organisation && <div role="alert" style={{ fontSize: '12.5px', color: '#B42318', marginTop: '5px' }}>{fieldErrors.organisation}</div>}</div>
                <div>
                  <label className="lbl">Your role</label>
                  <div className="pill-group" id="role-pills">
                    {['Sponsor','CRO','TMF Lead','CRA / CTA','QA','Regulatory','Other'].map((r, i) => (
                      <span key={r} className={`pill${i === 0 ? ' active' : ''}`} onClick={(e) => { demoWin().__selectPill(e.currentTarget, 'role-pills'); setFormData(p => ({...p, role: r})); }}>{r}</span>
                    ))}
                  </div>
                </div>
                <button className="btn-primary" onClick={continueFromAboutYou}>
                  Continue
                </button>
              </div>

              {/* STEP 1 */}
              <div className="step" id="step-1">
                <button className="btn-back" onClick={() => demoWin().__goStep(0)}>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></svg>
                  Back
                </button>
                <p className="step-label">Tell us about your trial</p>
                <div>
                  <label className="lbl">Trial phase</label>
                  <div className="pill-group" id="phase-pills">
                    {['Phase I','Phase II','Phase III','Phase IV','Observational','Feasibility'].map((p, i) => (
                      <span key={p} className={`pill${i === 1 ? ' active' : ''}`} onClick={(e) => { demoWin().__selectPill(e.currentTarget, 'phase-pills'); setFormData(prev => ({...prev, trialPhase: p})); }}>{p}</span>
                    ))}
                  </div>
                </div>
                <div>
                  <label className="lbl">Team size</label>
                  <div className="pill-group" id="size-pills">
                    {['1-5','6-20','21-50','50+'].map((s, i) => (
                      <span key={s} className={`pill${i === 1 ? ' active' : ''}`} onClick={(e) => { demoWin().__selectPill(e.currentTarget, 'size-pills'); setFormData(prev => ({...prev, teamSize: s})); }}>{s}</span>
                    ))}
                  </div>
                </div>
                <div><label className="lbl" htmlFor="demo-msg">What are you looking to solve?</label><textarea id="demo-msg" className="field" placeholder="e.g. We need our TMF, site files and participant diaries in one place for a Phase II trial starting Q3..." value={formData.message} onChange={e => setFormData(p => ({...p, message: e.target.value}))}></textarea></div>
                <button className="btn-primary" onClick={() => demoWin().__goStep(2)}>
                  Continue
                </button>
              </div>

              {/* STEP 2 */}
              <div className="step" id="step-2">
                <button className="btn-back" onClick={() => demoWin().__goStep(1)}>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></svg>
                  Back
                </button>
                <p className="step-label">Pick a preferred slot</p>
                <p style={{ fontSize: '14px', color: 'var(--text-muted)', marginTop: '-6px' }}>Sessions are 1 hour via video call, Monday to Friday, 9am–5pm CST.</p>
                <div style={{ background: 'var(--bg-sec)', borderRadius: '16px', padding: '16px', boxShadow: 'inset 0 0 0 1px var(--border)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
                    <button aria-label="Previous month" onClick={() => demoWin().__calNav(-1)} style={{ background: '#fff', border: '1px solid var(--border)', borderRadius: '10px', padding: '6px 10px', cursor: 'pointer', display: 'flex', alignItems: 'center' }}>
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--text-muted)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6"/></svg>
                    </button>
                    <span id="cal-month-label" style={{ fontSize: '15px', fontWeight: 700, color: 'var(--navy)' }}></span>
                    <button aria-label="Next month" onClick={() => demoWin().__calNav(1)} style={{ background: '#fff', border: '1px solid var(--border)', borderRadius: '10px', padding: '6px 10px', cursor: 'pointer', display: 'flex', alignItems: 'center' }}>
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--text-muted)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 18 15 12 9 6"/></svg>
                    </button>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7,1fr)', gap: '2px', marginBottom: '4px' }}>
                    {['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map((d, i) => (
                      <div key={d} style={{ textAlign: 'center', fontSize: '11.5px', fontWeight: 600, color: i >= 5 ? '#C5CAD6' : 'var(--text-muted)', padding: '4px 0' }}>{d}</div>
                    ))}
                  </div>
                  <div id="cal-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(7,1fr)', gap: '4px' }}></div>
                </div>
                <div id="selected-date-display" style={{ display: 'none', fontSize: '14px', fontWeight: 600, color: 'var(--orange-dark)', background: 'var(--orange-light)', border: '1px solid var(--orange)', borderRadius: '12px', padding: '10px 14px', alignItems: 'center', gap: '8px' }}>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
                  <span id="selected-date-text"></span>
                </div>
                <div id="time-slots-wrap" style={{ display: 'none' }}>
                  <label className="lbl">Pick a time (CST)</label>
                  <div id="time-slots" style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: '8px', maxHeight: '180px', overflowY: 'auto', paddingRight: '2px' }}></div>
                </div>
                <button className="btn-primary" id="request-btn" onClick={submitDemo} disabled={submitting} style={{ opacity: '0.4', pointerEvents: 'none' }}>
                  {submitting ? 'Submitting...' : 'Request demo'}
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>
                </button>
                {submitError && <div role="alert" style={{ fontSize: '14px', color: '#912018', background: '#FEF3F2', borderRadius: '12px', padding: '10px 14px', boxShadow: 'inset 0 0 0 1px #FECDCA' }}>{submitError}</div>}
              </div>

              {/* STEP 3 SUCCESS */}
              <div className="step" id="step-3">
                <div className="success-wrap">
                  <div className="success-circle">
                    <svg width="32" height="32" viewBox="0 0 30 30" fill="none">
                      <polyline points="6,15 12,21 24,9" stroke="#10B981" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" strokeDasharray="40" strokeDashoffset="40" style={{ animation: 'checkDraw .55s ease .3s forwards' }}/>
                    </svg>
                  </div>
                  <div style={{ animation: 'fadeUp .4s ease .2s both' }}>
                    <div className="success-title">Request received!</div>
                    <p className="success-sub">Thanks. Our team has your request and will email you to confirm the time.</p>
                  </div>
                  <div className="next-steps" style={{ animation: 'fadeUp .4s ease .35s both' }}>
                    <div className="ns-title">What happens next</div>
                    <div className="ns-item">
                      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#E8601C" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7"/></svg>
                      Our team reviews your request
                    </div>
                    <div className="ns-item">
                      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#E8601C" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/></svg>
                      We email you to confirm the time
                    </div>
                    <div className="ns-item">
                      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#E8601C" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}><polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2" ry="2"/></svg>
                      1-hour personalised video session
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="band">
          <div className="wrap reveal">
            <div>
              <h2>Just have a quick question?</h2>
              <p>Send our team a message instead and we&apos;ll reply by email.</p>
            </div>
            <a href="/contact.html" className="ghost">Talk to sales</a>
          </div>
        </section>
      </main>

      <footer>
        <div className="wrap">
          <div className="foot-grid">
            <div className="foot-brand">
              <Link href="/" className="brand"><img src="/images/home/logo-mark.png" width={157} height={139} alt="" style={{ width: '26px' }} /><span style={{ fontSize: '17px' }}>Trial360 <b>OS</b></span></Link>
              <p>The operating system for clinical trial operations, from feasibility to database lock.</p>
            </div>
            <div className="foot-col">
              <h5>Platform</h5>
              <a href="/index.html#platform">Overview</a>
              <a href="/index.html#lifecycle">Lifecycle</a>
              <a href="/index.html#analytics">Analytics</a>
              <a href="/index.html#compliance">Security</a>
            </div>
            <div className="foot-col">
              <h5>Find</h5>
              <a href="/trialfinder360.html">Find a Clinical Trial</a>
              <Link href="/blog">Blog</Link>
              <a href="/contact.html">Talk to sales</a>
            </div>
            <div className="foot-col">
              <h5>Legal</h5>
              <a href="/trust">Trust Center</a>
            </div>
          </div>
        </div>
        <div className="foot-mark">
          <div className="wrap">
            <div className="foot-word reveal" aria-hidden="true"><img src="/images/home/logo-mark-light.png" width={157} height={139} alt="" loading="lazy" />Trial360&nbsp;<b>OS</b></div>
            <div className="foot-rule"></div>
            <p className="foot-copy">© {new Date().getFullYear()} Trial360 OS. All rights reserved.</p>
          </div>
        </div>
      </footer>
    </>
  );
}
