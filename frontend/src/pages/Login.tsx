import { useState, useEffect } from 'react';
import { useNavigate, Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { Eye, EyeOff, Zap, Shield, Lock, User, AlertCircle, Wrench, Cpu, Gauge, HardHat, BarChart3, ArrowRight, Sun, CheckCircle2, Cog, Droplets, Truck, Settings, Activity } from 'lucide-react';
import { DEPT_NAME, COMPANY_NAME, COMPANY_LOC } from '../config/dept';

// Login: full-page photo (glass factory, solar panels, green campus — /login-bg.jpg) with headline + live cards on the left,
// brand, sign-in card and future-of-maintenance tiles on the right.

const QUOTES = [
  { text: 'An ounce of prevention is worth a pound of cure.', author: 'Benjamin Franklin' },
  { text: 'Maintenance is not a cost — it is an investment in reliability.', author: '' },
  { text: 'Safety is not a gadget but a state of mind.', author: '' },
  { text: 'Quality means doing it right when no one is looking.', author: 'Henry Ford' },
  { text: 'Excellence is never an accident — it is the result of high intention and skilful execution.', author: 'Aristotle' },
];
const AREAS: [typeof Zap, string][] = [[Wrench, 'Mechanical'], [Truck, 'Conveyors'], [Cog, 'Gear Box'], [Activity, 'Pumps & Fans'], [Droplets, 'Utilities'], [Settings, 'Maintenance'], [BarChart3, 'Analytics']];

// Mechanical plant backdrop: conveyors, motor/gearbox and utility pipework.
function MechanicalFx() {
  return (
    <svg className="lg-fx" viewBox="0 0 1536 864" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id="mechSky" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#0875DF"/><stop offset=".48" stopColor="#55B8F5"/><stop offset="1" stopColor="#DDF3FF"/></linearGradient>
        <linearGradient id="mechSteel" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#94A3B8"/><stop offset=".5" stopColor="#334155"/><stop offset="1" stopColor="#0F172A"/></linearGradient>
        <linearGradient id="mechPipe" x1="0" y1="0" x2="1" y2="0"><stop stopColor="#38BDF8"/><stop offset=".5" stopColor="#0EA5E9"/><stop offset="1" stopColor="#075985"/></linearGradient>
      </defs>
      <path d="M0 0H1536V864H0Z" fill="url(#mechSky)"/>
      {Array.from({length:16},(_,i)=><path key={'v'+i} d={`M${i*105} 0V864`} stroke="#93C5FD" strokeOpacity=".07"/>)}
      {Array.from({length:9},(_,i)=><path key={'h'+i} d={`M0 ${i*105}H1536`} stroke="#93C5FD" strokeOpacity=".06"/>)}
      <g opacity=".75" stroke="#64748B" strokeWidth="12" fill="none"><path d="M40 130H1490M40 130V760M1490 130V760M40 760H1490"/><path d="M180 130V760M480 130V760M800 130V760M1120 130V760" strokeWidth="5"/></g>
      <g transform="translate(330 300) rotate(-6)"><path d="M0 0H850V150H0Z" fill="#1E293B" stroke="#94A3B8" strokeWidth="8"/>{Array.from({length:21},(_,i)=><rect key={i} x={i*40+5} y="8" width="25" height="132" rx="12" fill="url(#mechSteel)"/>) }<path d="M0 150H850" stroke="#F59E0B" strokeWidth="8"/></g>
      <g transform="translate(650 590)"><rect x="-180" y="-65" width="205" height="130" rx="18" fill="#1D4ED8" stroke="#93C5FD" strokeWidth="5"/>{Array.from({length:9},(_,i)=><path key={i} d={`M${-150+i*20} -52V52`} stroke="#60A5FA" strokeWidth="5"/>) }<path d="M25 -85H185L225 -45V65L185 85H25Z" fill="url(#mechSteel)" stroke="#CBD5E1" strokeWidth="5"/><circle cx="125" cy="0" r="54" fill="#334155" stroke="#CBD5E1" strokeWidth="7"/><circle cx="125" cy="0" r="18" fill="#0F172A"/><path d="M225 0H290" stroke="#CBD5E1" strokeWidth="18"/></g>
      <g fill="none" stroke="url(#mechPipe)" strokeWidth="25" strokeLinejoin="round"><path d="M1180 120V340Q1180 375 1215 375H1530"/><path d="M1320 120V245Q1320 275 1350 275H1530"/><path d="M1100 460V650Q1100 680 1130 680H1530"/></g>
      <g fill="#0C4A6E" stroke="#7DD3FC" strokeWidth="5"><circle cx="1180" cy="375" r="25"/><circle cx="1320" cy="275" r="25"/><circle cx="1100" cy="650" r="25"/></g>
      <g transform="translate(900 345)" opacity=".98">
        <ellipse cx="0" cy="450" rx="185" ry="24" fill="#0F3D68" opacity=".25"/>
        <path d="M-130 505Q-145 360 -95 245Q-70 190 0 185Q75 190 105 245Q150 360 130 505Z" fill="#082F58"/>
        <path d="M-100 260Q-35 220 0 235Q40 220 95 260L120 480H-125Z" fill="#FACC15"/>
        <path d="M-83 270L-55 270L-35 485H-95Z M55 270L82 270L100 485H42Z" fill="#E2F2F8"/>
        <path d="M-110 325Q-150 350 -175 430L-125 458L-70 370 M100 325Q150 350 175 430L125 458L70 370" fill="none" stroke="#082F58" strokeWidth="55" strokeLinecap="round"/>
        <path d="M-170 430L-210 500M170 430L205 500" stroke="#CBD5E1" strokeWidth="25" strokeLinecap="round"/>
        <path d="M-28 190V245M28 190V245" stroke="#F1C7A7" strokeWidth="35" strokeLinecap="round"/>
        <ellipse cx="0" cy="125" rx="72" ry="88" fill="#B87954"/>
        <path d="M-72 105Q-72 5 0 12Q75 12 74 110L58 75Q0 42 -60 80Z" fill="#172033"/>
        <path d="M-88 62Q-72 -30 0 -34Q78 -28 90 62L65 50Q0 22 -65 52Z" fill="#F8FAFC" stroke="#CBD5E1" strokeWidth="7"/>
        <path d="M-82 57H82" stroke="#F59E0B" strokeWidth="9"/>
        <path d="M-25 125H25" stroke="#334155" strokeWidth="7" strokeLinecap="round"/>
        <path d="M-90 425L-120 520M90 425L120 520" stroke="#E2E8F0" strokeWidth="18" strokeLinecap="round"/>
        <path d="M-5 370L-80 490M15 370L90 490" stroke="#94A3B8" strokeWidth="15" strokeLinecap="round"/>
      </g>
      <path d="M0 780L1536 690V864H0Z" fill="#0B3157" opacity=".24"/>
    </svg>
  );
}

// ── Future-of-maintenance illustrations (original SVG, animated) ──
const RobotArm = () => (
  <svg viewBox="0 0 120 100" width="100%" height="100%" aria-hidden="true">
    <defs><linearGradient id="ra" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#60A5FA"/><stop offset="1" stopColor="#2563EB"/></linearGradient></defs>
    <rect x="18" y="84" width="44" height="9" rx="3" fill="#334155"/><rect x="28" y="74" width="24" height="12" rx="3" fill="#475569"/>
    <g transform="translate(40 74)">
      <g><animateTransform attributeName="transform" type="rotate" values="-8;10;-8" dur="4s" repeatCount="indefinite"/>
        <rect x="-6" y="-40" width="12" height="42" rx="6" fill="url(#ra)"/><circle r="8" fill="#1E40AF"/>
        <g transform="translate(0 -38)">
          <g><animateTransform attributeName="transform" type="rotate" values="55;25;55" dur="4s" repeatCount="indefinite"/>
            <circle r="7" fill="#1E40AF"/><rect x="-5" y="-4" width="40" height="10" rx="5" fill="url(#ra)"/>
            <g transform="translate(38 1)"><circle r="5" fill="#F59E0B"/><path d="M3 -6 l9 -3 M3 6 l9 3" stroke="#64748B" strokeWidth="3" strokeLinecap="round"/></g>
          </g>
        </g>
      </g>
    </g>
    <circle cx="96" cy="78" r="9" fill="#FDE68A"><animate attributeName="r" values="8;10;8" dur="2s" repeatCount="indefinite"/></circle>
    <rect x="86" y="86" width="22" height="6" rx="2" fill="#CBD5E1"/>
  </svg>
);
const AiChip = () => (
  <svg viewBox="0 0 120 100" width="100%" height="100%" aria-hidden="true">
    <defs><linearGradient id="ai" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#A78BFA"/><stop offset="1" stopColor="#6D28D9"/></linearGradient></defs>
    {[20, 34, 48, 62, 76].map(y => <g key={y}><line x1="22" y1={y} x2="38" y2={y} stroke="#C4B5FD" strokeWidth="2"/><line x1="82" y1={y} x2="98" y2={y} stroke="#C4B5FD" strokeWidth="2"/></g>)}
    {[44, 54, 64, 74].map(x => <g key={x}><line x1={x} y1="4" x2={x} y2="14" stroke="#C4B5FD" strokeWidth="2"/><line x1={x} y1="82" x2={x} y2="94" stroke="#C4B5FD" strokeWidth="2"/></g>)}
    <rect x="36" y="12" width="48" height="72" rx="10" fill="url(#ai)"/>
    <text x="60" y="54" textAnchor="middle" fontSize="20" fontWeight="900" fill="#fff" fontFamily="Inter, Arial">AI</text>
    <path d="M44 66 l8 -6 l6 4 l8 -10 l10 6" stroke="#FDE68A" strokeWidth="2.4" fill="none" strokeLinecap="round" strokeDasharray="60" strokeDashoffset="60"><animate attributeName="stroke-dashoffset" values="60;0;0" dur="3s" repeatCount="indefinite"/></path>
    {[[22, 20], [98, 48], [64, 94]].map(([x, y], i) => <circle key={i} cx={x} cy={y} r="3.5" fill="#FDE047"><animate attributeName="opacity" values="0;1;0" dur="1.8s" begin={`${i * .6}s`} repeatCount="indefinite"/></circle>)}
  </svg>
);
const Drone = () => (
  <svg viewBox="0 0 120 100" width="100%" height="100%" aria-hidden="true">
    <g><animateTransform attributeName="transform" type="translate" values="0 0;0 -5;0 0" dur="2.4s" repeatCount="indefinite"/>
      <path d="M60 46 L42 74 L78 74 Z" fill="#22D3EE" opacity=".25"><animate attributeName="opacity" values=".12;.35;.12" dur="2s" repeatCount="indefinite"/></path>
      <line x1="30" y1="30" x2="90" y2="30" stroke="#334155" strokeWidth="4" strokeLinecap="round"/>
      {[30, 90].map(x => <g key={x}><rect x={x - 3} y="22" width="6" height="8" fill="#334155"/>
        <ellipse cx={x} cy="20" rx="16" ry="3" fill="#94A3B8"><animate attributeName="rx" values="16;4;16" dur=".25s" repeatCount="indefinite"/></ellipse></g>)}
      <rect x="46" y="28" width="28" height="16" rx="7" fill="#0EA5E9"/><circle cx="60" cy="46" r="4" fill="#0F172A"/><circle cx="60" cy="46" r="1.6" fill="#22D3EE"/>
    </g>
    <rect x="36" y="76" width="48" height="16" rx="3" fill="#CBD5E1"/>{[42, 52, 62, 72].map(x => <rect key={x} x={x} y="80" width="6" height="8" rx="1" fill="#94A3B8"/>)}
    <circle cx="66" cy="84" r="3" fill="#EF4444"><animate attributeName="opacity" values="1;.2;1" dur="1s" repeatCount="indefinite"/></circle>
  </svg>
);
const IotWave = () => (
  <svg viewBox="0 0 120 100" width="100%" height="100%" aria-hidden="true">
    <rect x="10" y="16" width="100" height="62" rx="10" fill="#0F172A"/>
    {[30, 47, 64].map(y => <line key={y} x1="18" y1={y} x2="102" y2={y} stroke="#1E293B"/>)}
    <path d="M18 47 Q 24 30 30 47 T 42 47 T 54 47 Q 58 22 62 47 T 74 47 T 86 47 T 102 47" stroke="#22C55E" strokeWidth="2.4" fill="none" strokeDasharray="160" strokeDashoffset="160">
      <animate attributeName="stroke-dashoffset" values="160;0" dur="2.4s" repeatCount="indefinite"/></path>
    <circle cx="96" cy="24" r="3" fill="#22C55E"><animate attributeName="opacity" values="1;.2;1" dur="1.2s" repeatCount="indefinite"/></circle>
    <text x="18" y="27" fontSize="7" fill="#94A3B8" fontFamily="Inter, Arial">VIBRATION · MOTOR 3</text>
    <rect x="44" y="82" width="32" height="12" rx="6" fill="#DCFCE7"/><text x="60" y="91" textAnchor="middle" fontSize="7.5" fontWeight="800" fill="#15803D" fontFamily="Inter, Arial">HEALTHY</text>
  </svg>
);
const FUTURE: [() => JSX.Element, string, string, string][] = [
  [RobotArm, 'Mechanical Automation', 'Equipment automation', '#2563EB'],
  [AiChip, 'Conveyor Monitoring', 'Material handling systems', '#7C3AED'],
  [Drone, 'Predictive Maintenance', 'Prevent failures early', '#0891B2'],
  [IotWave, 'Utilities Management', 'Pumps, fans & utilities', '#16A34A'],
];

export default function Login() {
  const { login, isAuthenticated, loading } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [quoteIdx, setQuoteIdx] = useState(0);
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    const id = setInterval(() => { setVisible(false); setTimeout(() => { setQuoteIdx(i => (i + 1) % QUOTES.length); setVisible(true); }, 380); }, 6000);
    return () => clearInterval(id);
  }, []);

  if (isAuthenticated) return <Navigate to="/dashboard" replace />;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(''); setSubmitting(true);
    const result = await login(email, password);
    if (result === true) navigate('/dashboard');
    else setError(result);
    setSubmitting(false);
  };
  const q = QUOTES[quoteIdx];
  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

  return (
    <>
      <style>{`
        .lg-wrap { min-height: 100vh; display: flex; position: relative; font-family: Inter, system-ui, sans-serif; background: linear-gradient(120deg,#0875df 0%,#39a5f4 44%,#eaf6ff 100%); }
        .lg-wrap::before { content: ''; position: absolute; inset: 0; pointer-events: none;
          background: linear-gradient(90deg,rgba(0,91,190,.18) 0%,rgba(12,111,207,.08) 58%,rgba(255,255,255,.25) 100%); }
        .lg-fx { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; z-index: 0; }
        .lg-hero { flex: 1 1 64%; position: relative; z-index: 1; display: flex; flex-direction: column; min-height: 100vh; }
        .lg-copy { position: relative; z-index: 2; padding: 44px 56px 0; color: #fff; }
        .lg-live { display: flex; gap: 14px; flex-wrap: wrap; padding: 26px 56px 0; position: relative; z-index: 2; }
        .lg-livecard { display: flex; align-items: center; gap: 12px; padding: 12px 16px; border-radius: 16px; background: rgba(255,255,255,.9); backdrop-filter: blur(10px);
          box-shadow: 0 14px 30px -14px rgba(15,23,42,.45); color: #0F172A; animation: lg-float 5s ease-in-out infinite; }
        .lg-side { flex: 0 0 36%; position: relative; z-index: 1; display: flex; align-items: center; justify-content: center; padding: 32px 24px; }
        .lg-col { width: 100%; max-width: 520px; display: flex; flex-direction: column; align-items: center; gap: 18px; }
        .lg-brand { width: 100%; max-width: 440px; box-sizing: border-box; display: flex; flex-direction: column; align-items: center; gap: 0; background: #fff; border-radius: 20px; overflow: hidden; box-shadow: 0 20px 50px -14px rgba(15,23,42,.22), 0 0 0 1px rgba(226,232,240,.8); animation: lg-up .5s ease both; }
        .lg-logo { width: 100%; box-sizing: border-box; display: flex; justify-content: center; padding: 16px 26px 10px; }
        .lg-portal { text-align: center; line-height: 1.35; }
        .lg-portal { width: 100%; box-sizing: border-box; padding: 9px 16px 12px; border-top: 1px solid #EEF2F7; background: linear-gradient(180deg, #F8FAFF, #fff); }
        .lg-portal-name { display: inline-flex; align-items: center; gap: 6px; font-size: 15px; font-weight: 800; color: #1E3A8A; letter-spacing: .2px; }
        .lg-portal-co { font-size: 10.6px; color: #64748B; margin-top: 2px; white-space: nowrap; letter-spacing: -.05px; }
        .lg-logo img { height: 86px; max-width: 100%; display: block; }
        .lg-future { width: 100%; }
        .lg-future-head { text-align: center; font-size: 12.5px; color: #334155; margin: 0 auto 10px; width: fit-content; padding: 4px 14px; border-radius: 999px; background: rgba(255,255,255,.85); backdrop-filter: blur(6px); }
        .lg-future-head span { font-weight: 800; background: linear-gradient(90deg,#2563EB,#7C3AED,#0891B2); -webkit-background-clip: text; background-clip: text; color: transparent; }
        .lg-tiles { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; }
        .lg-tile { background: rgba(255,255,255,.95); backdrop-filter: blur(6px); border-radius: 14px; padding: 10px 10px 12px; text-align: center; box-shadow: 0 8px 22px -14px rgba(15,23,42,.25), 0 0 0 1px rgba(226,232,240,.8); animation: lg-up .6s ease both; transition: transform .2s; }
        .lg-tile:hover { transform: translateY(-3px); }
        .lg-tile-art { height: 78px; border-radius: 10px; margin-bottom: 8px; padding: 4px; }
        .lg-card { width: 100%; max-width: 440px; background: #fff; border-radius: 22px; padding: 34px 34px 26px; box-shadow: 0 20px 50px -12px rgba(15,23,42,.18), 0 0 0 1px rgba(226,232,240,.8); animation: lg-up .6s ease both; }
        .lg-input { width: 100%; box-sizing: border-box; padding: 12px 40px 12px 40px; font-size: 14px; border: 1.5px solid #E2E8F0; border-radius: 12px; background: #F8FAFC; color: #0F172A; outline: none; transition: border-color .2s, box-shadow .2s, background .2s; }
        .lg-input:focus { border-color: #3B82F6; background: #fff; box-shadow: 0 0 0 4px rgba(59,130,246,.15); }
        .lg-btn { width: 100%; display: flex; align-items: center; justify-content: center; gap: 8px; padding: 13px 18px; border: none; border-radius: 12px; cursor: pointer; font-size: 15px; font-weight: 700; color: #fff;
          background: linear-gradient(90deg, #2563EB, #0EA5E9, #2563EB); background-size: 200% 100%; animation: lg-flow 6s linear infinite; box-shadow: 0 10px 24px -8px rgba(37,99,235,.55); transition: transform .15s; }
        .lg-btn:hover { transform: translateY(-1px); } .lg-btn:disabled { opacity: .7; cursor: default; transform: none; }
        .lg-pill { display: inline-flex; align-items: center; gap: 6px; padding: 6px 12px; border-radius: 999px; font-size: 12px; font-weight: 600; color: #fff; background: rgba(255,255,255,.16); border: 1px solid rgba(255,255,255,.28); backdrop-filter: blur(6px); }
        @keyframes lg-float { 0%,100% { transform: translateY(0); } 50% { transform: translateY(-6px); } }
        @keyframes lg-up { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: none; } }
        @keyframes lg-flow { from { background-position: 0% 0; } to { background-position: 200% 0; } }
        @media (min-width: 901px) and (max-height: 980px) {
          .lg-side { padding: 16px 24px; } .lg-col { gap: 12px; }
          .lg-logo { padding: 10px 18px 6px; } .lg-logo img { height: 64px; } .lg-portal { padding: 7px 14px 9px; } .lg-copy { padding-top: 30px; } .lg-live { padding-top: 16px; }
          .lg-card { padding: 24px 28px 18px; } .lg-card form { gap: 12px !important; }
          .lg-tile-art { height: 50px; margin-bottom: 5px; } .lg-tile { padding: 7px 8px 8px; } .lg-col { gap: 10px; } .lg-future-head { margin-bottom: 6px; }
        }
        @media (min-width: 901px) and (max-height: 800px) {
          .lg-logo img { height: 50px; } .lg-logo { padding: 8px 16px 4px; } .lg-portal { padding: 5px 12px 7px; }
          .lg-card { padding: 20px 26px 14px; } .lg-card > div:first-child { margin-bottom: 14px !important; }
          .lg-tile-art { height: 42px; } .lg-tile-sub { display: none; }
        }
        @media (max-width: 900px) {
          .lg-wrap { flex-direction: column; }
          .lg-wrap { background: #F1F5F9; overflow-x: hidden; }
          .lg-wrap::before { display: none; } .lg-fx { display: none; }
          .lg-hero { min-height: 340px; flex: 0 0 auto; background: linear-gradient(180deg,rgba(23,64,175,.45),rgba(241,245,249,0) 80%,#F1F5F9),linear-gradient(120deg,#0875df,#39a5f4); }
          .lg-portal-co { white-space: normal; }
          .lg-copy { padding: 24px 20px 0; } .lg-copy h1 { font-size: 26px !important; } .lg-hide-sm { display: none !important; }
          .lg-side { flex: 1 0 auto; padding: 0 16px 32px; margin-top: -70px; position: relative; z-index: 3; }
          .lg-logo img { height: 60px; } .lg-tiles { grid-template-columns: repeat(2, 1fr); }
        }
      `}</style>

      <div className="lg-wrap">
        <MechanicalFx/>
        {/* LEFT — sunrise over the plant */}
        <div className="lg-hero">
          <div className="lg-copy">
            <div className="lg-pill" style={{ marginBottom: 14, marginTop: 8 }}><Settings size={13}/> Keeping machinery running at its best</div>
            <h1 style={{ fontSize: 40, lineHeight: 1.12, fontWeight: 900, margin: '0 0 12px', letterSpacing: -.5, textShadow: '0 2px 14px rgba(15,23,42,.25)', maxWidth: 560 }}>
              Smart maintenance for a <span style={{ background: 'linear-gradient(90deg,#FDE047,#FDBA12)', WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent' }}>stronger,</span> more efficient plant.
            </h1>
            <p className="lg-hide-sm" style={{ fontSize: 15, lineHeight: 1.6, opacity: .92, margin: '0 0 18px', maxWidth: 520 }}>
              Jobs, tools, spares, PM, attendance and more — one place for the {DEPT_NAME} team to plan, act and improve every day.
            </p>
            <div className="lg-hide-sm" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', maxWidth: 560 }}>
              {AREAS.map(([I, t]) => <span key={t} className="lg-pill"><I size={12}/> {t}</span>)}
            </div>
          </div>
          <div className="lg-live lg-hide-sm">
            <div className="lg-livecard"><span style={{ width: 34, height: 34, borderRadius: 10, background: '#DCFCE7', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><CheckCircle2 size={20} color="#16A34A"/></span>
              <div><div style={{ fontSize: 11, color: '#64748B' }}>Plant uptime</div><div style={{ fontSize: 19, fontWeight: 900 }}>98.5%</div></div></div>
            <div className="lg-livecard" style={{ animationDelay: '.8s', minWidth: 170 }}><span style={{ width: 34, height: 34, borderRadius: 10, background: '#DBEAFE', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><BarChart3 size={18} color="#2563EB"/></span>
              <div style={{ flex: 1 }}><div style={{ fontSize: 11, color: '#64748B' }}>PM completed</div><div style={{ height: 7, borderRadius: 4, background: '#E2E8F0', marginTop: 6, overflow: 'hidden' }}><div style={{ height: '100%', width: '88%', borderRadius: 4, background: 'linear-gradient(90deg,#2563EB,#0EA5E9)' }}/></div></div></div>
            <div className="lg-livecard" style={{ animationDelay: '1.6s' }}><span style={{ width: 34, height: 34, borderRadius: 10, background: '#FEF3C7', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Zap size={18} color="#F59E0B" fill="#F59E0B"/></span>
              <div><div style={{ fontSize: 11, color: '#64748B' }}>Mechanical energy today</div><div style={{ fontSize: 19, fontWeight: 900 }}>+8.7% <span style={{ fontSize: 12, color: '#16A34A' }}>▲</span></div></div></div>
          </div>
          <div className="lg-hide-sm" style={{ position: 'relative', zIndex: 2, marginTop: 'auto', padding: '0 56px 28px' }}>
            <div style={{ maxWidth: 520, padding: '12px 16px', borderRadius: 14, background: 'rgba(15,23,42,.45)', border: '1px solid rgba(255,255,255,.18)', backdropFilter: 'blur(8px)', color: '#fff', transition: 'opacity .38s', opacity: visible ? 1 : 0 }}>
              <div style={{ fontSize: 13, fontStyle: 'italic', lineHeight: 1.5 }}>“Reliable maintenance · Sustainable tomorrow”</div>
              
            </div>
          </div>
        </div>

        {/* RIGHT — sign in */}
        <div className="lg-side">
          <div className="lg-col">
          <div className="lg-brand">
            <div className="lg-logo"><img src="/logo.svg" alt={COMPANY_NAME}/></div>
            <div className="lg-portal">
              <div className="lg-portal-name"><Zap size={13} fill="#F59E0B" color="#F59E0B"/> {DEPT_NAME} Maintenance Portal</div>
              <div className="lg-portal-co">{COMPANY_NAME} · {COMPANY_LOC}</div>
            </div>
          </div>
          <div className="lg-card">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 22 }}>
              <div style={{ width: 44, height: 44, borderRadius: 14, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'linear-gradient(135deg,#2563EB,#0EA5E9)', boxShadow: '0 8px 18px -6px rgba(37,99,235,.6)' }}><Zap size={22} color="#FDE047" fill="#FDE047"/></div>
              <div><div style={{ fontSize: 22, fontWeight: 900, color: '#0F172A', letterSpacing: -.3 }}>{greet} 👋</div><div style={{ fontSize: 13, color: '#64748B' }}>Sign in to continue to the portal</div></div>
            </div>

            <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div>
                <label htmlFor="lg-id" style={{ fontSize: 12, color: '#334155', display: 'block', marginBottom: 6, fontWeight: 700 }}>Login ID or Email</label>
                <div style={{ position: 'relative' }}>
                  <User size={16} style={{ position: 'absolute', left: 14, top: '50%', transform: 'translateY(-50%)', color: '#94A3B8' }}/>
                  <input id="lg-id" type="text" value={email} onChange={e => setEmail(e.target.value.trim())} className="lg-input" placeholder="e.g. gt-74 or your email" required autoComplete="username" autoCapitalize="none" autoFocus/>
                </div>
              </div>
              <div>
                <label htmlFor="lg-pw" style={{ fontSize: 12, color: '#334155', display: 'block', marginBottom: 6, fontWeight: 700 }}>Password</label>
                <div style={{ position: 'relative' }}>
                  <Lock size={16} style={{ position: 'absolute', left: 14, top: '50%', transform: 'translateY(-50%)', color: '#94A3B8' }}/>
                  <input id="lg-pw" type={showPass ? 'text' : 'password'} value={password} onChange={e => setPassword(e.target.value)} className="lg-input" placeholder="Enter your password" required autoComplete="current-password"/>
                  <button type="button" onClick={() => setShowPass(s => !s)} aria-label={showPass ? 'Hide password' : 'Show password'} style={{ position: 'absolute', right: 10, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', color: '#64748B', cursor: 'pointer', padding: 6 }}>
                    {showPass ? <EyeOff size={16}/> : <Eye size={16}/>}
                  </button>
                </div>
              </div>
              {error && (
                <div role="alert" style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 14px', background: '#FEF2F2', border: '1px solid #FECACA', borderRadius: 10 }}>
                  <AlertCircle size={15} style={{ color: '#DC2626', flexShrink: 0 }}/><span style={{ fontSize: 13, color: '#B91C1C' }}>{error}</span>
                </div>
              )}
              <button type="submit" disabled={submitting || loading} className="lg-btn" style={{ marginTop: 4 }}>
                {submitting ? 'Signing in…' : <>Sign in <ArrowRight size={17}/></>}
              </button>
            </form>

            <div style={{ marginTop: 20, paddingTop: 16, borderTop: '1px solid #F1F5F9', display: 'flex', gap: 14, justifyContent: 'center', flexWrap: 'wrap' }}>
              {[[Shield, 'Role-based access'], [Zap, 'Real-time alerts'], [Lock, 'Secure session']].map(([I, t]: any) => (
                <div key={t} style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11.5, color: '#64748B' }}><I size={12} color="#2563EB"/> {t}</div>
              ))}
            </div>
            <div style={{ textAlign: 'center', marginTop: 12, fontSize: 11, color: '#94A3B8' }}>No login yet? Ask your Manager / Deputy Manager. · Session ends after 5 minutes of inactivity.</div>
          </div>
          <div className="lg-future">
            <div className="lg-future-head"><span>The future of maintenance is here</span> — ready for it? 🚀</div>
            <div className="lg-tiles">
              {FUTURE.map(([Art, t, sub, c], i) => (
                <div key={t} className="lg-tile" style={{ animationDelay: `${.15 + i * .1}s` }}>
                  <div className="lg-tile-art" style={{ background: `linear-gradient(160deg, ${c}14, ${c}05)` }}><Art/></div>
                  <div style={{ fontSize: 12, fontWeight: 800, color: '#0F172A', lineHeight: 1.25 }}>{t}</div>
                  <div className="lg-tile-sub" style={{ fontSize: 10.5, color: '#64748B', lineHeight: 1.3, marginTop: 2 }}>{sub}</div>
                </div>
              ))}
            </div>
          </div>
          </div>
        </div>
      </div>
    </>
  );
}
