import { useState } from 'react';
import { ArrowRight, Eye, EyeOff, KeyRound, UserPlus } from 'lucide-react';
import {
  AuthActionError,
  LOGIN_USERNAME_MAX,
  LOGIN_USERNAME_MIN,
  loginAccount,
  registerAccount,
} from '../firebase.ts';
import type { UserProfileData } from '../firebase.ts';
import firebaseConfig from '../../firebase-applet-config.json';
import { FitViewportBox } from './FitViewportBox.tsx';

interface AuthScreenProps {
  onAuthenticated: (profile: UserProfileData) => void;
}

export function AuthScreen({ onAuthenticated }: AuthScreenProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [loginUsername, setLoginUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [needsProviderSetup, setNeedsProviderSetup] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = loginUsername.trim();
    if (trimmed.length < LOGIN_USERNAME_MIN) {
      setErrorMsg(`A belépési felhasználónév legalább ${LOGIN_USERNAME_MIN} karakter legyen.`);
      return;
    }
    if (password.length < 6) {
      setErrorMsg('A jelszó legalább 6 karakter hosszú legyen.');
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    setNeedsProviderSetup(false);

    try {
      const profile =
        mode === 'register'
          ? await registerAccount(trimmed, password)
          : await loginAccount(trimmed, password);
      onAuthenticated(profile);
    } catch (err) {
      if (err instanceof AuthActionError) {
        setErrorMsg(err.message);
        setNeedsProviderSetup(Boolean(err.needsProviderSetup));
      } else {
        setErrorMsg('Nem sikerült a belépés. Próbáld újra.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-10 pointer-events-none flex items-center justify-start p-3 sm:p-5 sm:pl-8 overflow-hidden">
      <FitViewportBox
        align="left"
        paddingX={24}
        paddingY={16}
        className="pointer-events-auto w-[min(420px,calc(100vw-1.5rem))] drop-shadow-[0_1px_4px_rgba(0,0,0,0.88)]"
      >
        <div className="px-3 pt-1 pb-1.5">
          <h1 className="font-display text-lg font-extrabold text-white tracking-tight leading-tight">
            {mode === 'login' ? 'Fiók bejelentkezés' : 'Új fiók létrehozása'}
          </h1>
          <p className="text-[11px] text-slate-100 mt-0.5">
            {mode === 'login'
              ? 'Lépj be bárhonnan a felhasználóneveddel és jelszavaddal'
              : 'Hozd létre fiókodat, hogy bármelyik eszközről elérhesd'}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="px-3 py-1.5 space-y-2.5">
          <div className="space-y-1">
            <label htmlFor="auth-username" className="block text-xs font-semibold text-slate-100">
              Belépési felhasználónév
            </label>
            <input
              id="auth-username"
              type="text"
              autoComplete="username"
              maxLength={LOGIN_USERNAME_MAX}
              autoFocus
              value={loginUsername}
              onChange={(e) => {
                setLoginUsername(e.target.value);
                if (errorMsg) setErrorMsg(null);
              }}
              placeholder="Pl. Bence99"
              className="w-full h-10 px-3 rounded-lg bg-[#141D33]/95 border border-white/15 text-white placeholder-slate-500 text-sm focus:outline-none focus:border-amber-400"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="auth-password" className="block text-xs font-semibold text-slate-100">
              Jelszó
            </label>
            <div className="relative">
              <input
                id="auth-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (errorMsg) setErrorMsg(null);
                }}
                placeholder="Legalább 6 karakter"
                className="w-full h-10 pl-3 pr-10 rounded-lg bg-[#141D33] border border-white/15 text-white placeholder-slate-500 text-sm focus:outline-none focus:border-amber-400"
              />
              <button
                type="button"
                aria-label={showPassword ? 'Jelszó elrejtése' : 'Jelszó megjelenítése'}
                onClick={() => setShowPassword((v) => !v)}
                className="absolute right-1 top-1/2 -translate-y-1/2 w-8 h-8 rounded-md text-slate-400 hover:text-white flex items-center justify-center cursor-pointer"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="p-2.5 rounded-lg bg-rose-500/15 border border-rose-500/35 text-xs text-rose-200 space-y-1"
            >
              <div>{errorMsg}</div>
              {needsProviderSetup && (
                <div className="text-[11px] text-amber-200 leading-relaxed">
                  Engedélyezd az <strong>Email/Password</strong> szolgáltatót a Firebase konzolban
                  (Projekt: <span className="font-mono-tabular">{firebaseConfig.projectId}</span> →
                  Authentication → Sign-in method → Email/Password).
                </div>
              )}
            </div>
          )}

          <div className="pt-0.5 space-y-2">
            <button
              type="submit"
              disabled={loading}
              className="w-full min-h-[42px] px-4 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 disabled:opacity-55 text-[#0B1120] font-bold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              {mode === 'login' ? (
                <KeyRound className="w-4 h-4 shrink-0" />
              ) : (
                <UserPlus className="w-4 h-4 shrink-0" />
              )}
              <span>
                {loading
                  ? mode === 'login'
                    ? 'Bejelentkezés...'
                    : 'Fiók létrehozása...'
                  : mode === 'login'
                    ? 'Bejelentkezés'
                    : 'Regisztráció és belépés'}
              </span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </button>

            <button
              type="button"
              disabled={loading}
              onClick={() => {
                setMode((m) => (m === 'login' ? 'register' : 'login'));
                setErrorMsg(null);
                setNeedsProviderSetup(false);
              }}
              className="w-full min-h-[38px] px-4 py-2 rounded-lg bg-[#141D33] hover:bg-[#1C2845] border border-white/15 text-slate-200 font-semibold text-xs flex items-center justify-center transition-colors cursor-pointer"
            >
              {mode === 'login'
                ? 'Még nincs fiókom · Új fiók létrehozása'
                : 'Már van fiókom · Vissza a bejelentkezéshez'}
            </button>
          </div>
        </form>
      </FitViewportBox>
    </div>
  );
}
