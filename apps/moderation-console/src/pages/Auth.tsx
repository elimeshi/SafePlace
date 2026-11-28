import { useEffect, useState, type ReactNode } from "react";
import { Navigate, useLocation } from "react-router-dom";
import type { AuthError, TotpEnrollment } from "../api/session";
import { useSession, type SessionNotice } from "../auth/SessionContext";
import { AUTH_PATH, homePath } from "../auth/state";
import { Button } from "../components/Button";
import { Field } from "../components/Field";
import { Icon } from "../components/Icon";
import { Wordmark } from "../components/Shell";
import { authCopy } from "../copy/auth";

/** Lab `auth()`: the gradient ground and the centred card. */
function AuthCard({ onSubmit, children }: { onSubmit?: () => void; children: ReactNode }) {
  return (
    <div className="desk">
      <div className="c-auth">
        <form
          className="c-authcard"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            onSubmit?.();
          }}
        >
          <Wordmark />
          {children}
        </form>
      </div>
    </div>
  );
}

function ErrorLine({ code }: { code: AuthError | NonNullable<SessionNotice> }) {
  return (
    <div className="c-banner red" role="alert">
      {authCopy.errors[code]}
    </div>
  );
}

const digits = (v: string) => v.replace(/\D/g, "").slice(0, 6);

function Login() {
  const { api, refresh, notice } = useSession();
  const c = authCopy.login;
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<AuthError | null>(null);

  const submit = async () => {
    if (busy || !email || !password) return;
    setBusy(true);
    const err = await api.signIn(email.trim(), password);
    if (err) setError(err);
    else await refresh();
    setBusy(false);
  };

  const shown = error ?? notice;
  return (
    <AuthCard onSubmit={submit}>
      <h2>{c.title}</h2>
      <p>{c.body}</p>
      {shown && <ErrorLine code={shown} />}
      <Field label={c.email} type="email" autoComplete="username" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} />
      <Field label={c.password} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
      <Button type="submit" variant="pri" disabled={busy || !email || !password}>
        {c.submit}
      </Button>
      <span className="c-hint">{c.forgot}</span>
    </AuthCard>
  );
}

/** Lab `.c-otp`: six boxes over one real input (paste and one-time-code autofill work). */
function OtpInput({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  const [focused, setFocused] = useState(true);
  return (
    <div className="c-otp">
      {Array.from({ length: 6 }, (_, i) => (
        <span key={i} className={focused && i === Math.min(value.length, 5) ? "focus" : undefined}>
          {value[i] ?? ""}
        </span>
      ))}
      <input
        aria-label={label}
        inputMode="numeric"
        autoComplete="one-time-code"
        autoFocus
        value={value}
        onChange={(e) => onChange(digits(e.target.value))}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
      />
    </div>
  );
}

function Mfa() {
  const { api, refresh } = useSession();
  const c = authCopy.mfa;
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<AuthError | null>(null);

  const submit = async () => {
    if (busy || code.length !== 6) return;
    setBusy(true);
    const err = await api.verifyTotp(code);
    if (err) {
      setError(err);
      setCode("");
    } else await refresh();
    setBusy(false);
  };

  return (
    <AuthCard onSubmit={submit}>
      <h2>{c.title}</h2>
      <p>{c.body}</p>
      {error && <ErrorLine code={error} />}
      <OtpInput value={code} onChange={setCode} label={c.codeLabel} />
      <Button type="submit" variant="pri" disabled={busy || code.length !== 6}>
        {c.submit}
      </Button>
      <span className="c-hint">{c.lost}</span>
    </AuthCard>
  );
}

/** The lab's placeholder pattern (three finder squares plus noise); never a scannable code. */
function QrPlaceholder() {
  const finder = (x: number, y: number, a: number, b: number) =>
    x >= a && x < a + 7 && y >= b && y < b + 7 && !(x > a && x < a + 6 && y > b && y < b + 6 && !(x > a + 1 && x < a + 5 && y > b + 1 && y < b + 5));
  return (
    <div className="c-qr" aria-hidden="true">
      {Array.from({ length: 441 }, (_, i) => {
        const x = i % 21;
        const y = Math.floor(i / 21);
        const inFinderZone = (x < 8 && y < 8) || (x > 12 && y < 8) || (x < 8 && y > 12);
        const on = finder(x, y, 0, 0) || finder(x, y, 14, 0) || finder(x, y, 0, 14) || ((x * 7 + y * 13 + x * y) % 3 === 0 && !inFinderZone);
        return <i key={i} className={on ? "b" : undefined} />;
      })}
    </div>
  );
}

function Enroll() {
  const { api, refresh } = useSession();
  const c = authCopy.enroll;
  const [enrollment, setEnrollment] = useState<TotpEnrollment | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<AuthError | null>(null);

  useEffect(() => {
    let live = true;
    api.enrollTotp().then(
      (e) => live && setEnrollment(e),
      () => live && setError("network")
    );
    return () => {
      live = false;
    };
  }, [api]);

  const submit = async () => {
    if (busy || !enrollment || code.length !== 6) return;
    setBusy(true);
    const err = await api.verifyTotp(code, enrollment.factorId);
    if (err) setError(err);
    else await refresh();
    setBusy(false);
  };

  const secret = enrollment?.secret ?? "";
  return (
    <AuthCard onSubmit={submit}>
      <h2>{c.title}</h2>
      <p>{c.body}</p>
      {error && <ErrorLine code={error} />}
      {enrollment?.qr ? (
        <div className="c-qr real" role="img" aria-label={c.qrLabel}>
          {/* Supabase's generated SVG QR (an authenticator secret), not a photo. */}
          <img src={enrollment.qr} alt="" />
        </div>
      ) : (
        <QrPlaceholder />
      )}
      <div className="c-link">
        <span>{secret.replace(/(.{4})(?=.)/g, "$1 ")}</span>
        <button type="button" aria-label={c.copySecret} disabled={!secret} onClick={() => void navigator.clipboard.writeText(secret)}>
          <Icon name="copy" />
        </button>
      </div>
      <Field
        label={c.code}
        inputMode="numeric"
        autoComplete="one-time-code"
        autoFocus
        value={code}
        onChange={(e) => setCode(digits(e.target.value))}
      />
      <Button type="submit" variant="pri" disabled={busy || !enrollment || code.length !== 6}>
        {c.submit}
      </Button>
    </AuthCard>
  );
}

function Deactivated() {
  const { signOut } = useSession();
  const c = authCopy.deactivated;
  return (
    <AuthCard>
      <h2>{c.title}</h2>
      <p>{c.body}</p>
      <Button variant="sec" onClick={() => void signOut()}>
        {c.back}
      </Button>
    </AuthCard>
  );
}

const SCREENS = { login: Login, not_staff: Login, mfa: Mfa, enroll: Enroll, deactivated: Deactivated } as const;

/** `/login/*`: shows the screen for the current step and keeps the URL in step with it. */
export function AuthRoute() {
  const { state } = useSession();
  const { pathname } = useLocation();
  if (!state) return null;
  if (state.step === "ready") return state.me ? <Navigate to={homePath(state.me)} replace /> : null;
  const path = AUTH_PATH[state.step];
  if (pathname !== path) return <Navigate to={path} replace />;
  const Screen = SCREENS[state.step];
  return <Screen />;
}
