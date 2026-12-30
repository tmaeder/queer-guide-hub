import { errorMessage } from '@/lib/errorMessage';
import { useEffect, useState } from 'react';
import { TrackLoader } from '@/components/transit/TrackLoader';
import { Navigate, useLocation, useSearchParams } from 'react-router';
import { motion, AnimatePresence } from 'motion/react';
import { useLocalizedNavigate } from '@/hooks/useLocalizedNavigate';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { FloatingInput } from '@/components/effects';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Eye, EyeOff } from '@/components/icons';
import { Wordmark } from '@/components/brand/Wordmark';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/hooks/use-toast';
import { useTurnstile } from '@/hooks/useTurnstile';
import { useTranslation } from 'react-i18next';
import Signup from '@/components/auth/Signup';
import { OAUTH_ENABLED, OAuthButtons } from '@/components/auth/OAuthButtons';
import { PasskeyButton } from '@/components/auth/PasskeyButton';
import { PageContainer } from '@/components/layout/PageContainer';
import { sanitizeRedirect } from '@/lib/authRedirect';
import { useMotionTokens } from '@/lib/motion';

type Mode = 'signin' | 'signup' | 'forgot';

export default function Auth() {
  const { tweens } = useMotionTokens();
  const navigate = useLocalizedNavigate();
  const { signIn, resetPassword, user, passwordRecovery } = useAuth();
  const { toast } = useToast();
  const { t } = useTranslation();
  const {
    token: captchaToken,
    widget: captcha,
    reset: resetCaptcha,
    required: captchaRequired,
  } = useTurnstile();

  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  // Where to land after sign-in: a gated tab (e.g. Messages) passes its target
  // via router state; fall back to ?redirect= or home.
  // Precedence: router state (set by in-app gates) > ?redirect= > ?next= > home.
  //
  // `?next=` is accepted as a deprecated alias for one release. It was never
  // read here, so every link using it — VenuesRails, PlanTripFromHereButton —
  // silently dropped its destination and dumped the user on the homepage.
  // Those call sites now emit ?redirect=, but bookmarked and external links
  // still carry ?next=.
  //
  // Every branch is sanitized: the value arrives from a URL anyone can craft,
  // and an unchecked one becomes an open redirect the moment a caller passes
  // it to window.location instead of the router.
  const redirectTo =
    sanitizeRedirect((location.state as { from?: string } | null)?.from) ??
    sanitizeRedirect(searchParams.get('redirect')) ??
    sanitizeRedirect(searchParams.get('next')) ??
    '/';
  const initialMode: Mode = searchParams.get('mode') === 'signup' ? 'signup' : 'signin';
  const [mode, setMode] = useState<Mode>(initialMode);

  useEffect(() => {
    const urlMode = searchParams.get('mode');
    if (mode === 'signup' && urlMode !== 'signup') {
      setSearchParams(
        (p) => {
          const next = new URLSearchParams(p);
          next.set('mode', 'signup');
          return next;
        },
        { replace: true },
      );
    } else if (mode !== 'signup' && urlMode === 'signup') {
      setSearchParams(
        (p) => {
          const next = new URLSearchParams(p);
          next.delete('mode');
          return next;
        },
        { replace: true },
      );
    }
  }, [mode, searchParams, setSearchParams]);
  const [isLoading, setIsLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resetSent, setResetSent] = useState(false);
  const [loginData, setLoginData] = useState({ email: '', password: '' });
  // Set by Signup the moment it submits. Only then is a signed-in `user` the
  // account being created; a user who was already signed in when they opened
  // ?mode=signup must be sent on, or they could create a second account.
  const [creatingAccount, setCreatingAccount] = useState(false);

  // Navigating in the render body is a side effect during render: it warns,
  // and it re-fires on every render until the route actually changes.
  //
  // Suppressed while Signup is creating an account: autoconfirm means signUp resolves with a live
  // session, so `user` flips while Signup is still deciding where to go. This
  // effect would win the race and dump a brand-new account on "/" — which is
  // exactly how the old verification screen became unreachable. Signup owns
  // its own destination (onboarding).
  useEffect(() => {
    if (user && !passwordRecovery && !creatingAccount) navigate(redirectTo);
  }, [user, passwordRecovery, creatingAccount, navigate, redirectTo]);

  // A recovery link mints a session, so this MUST come before the `user` check
  // below — otherwise the redirect wins and the user is bounced home with no
  // way to set a password, which is what made reset unusable.
  // RecoveryRedirect covers links that land on other paths entirely.
  if (passwordRecovery) {
    return <Navigate to="/auth/reset-password" replace />;
  }

  // While Signup is creating an account, a signed-in `user` is that account;
  // keep rendering so Signup can complete its navigation to onboarding.
  if (user && !creatingAccount) {
    return null;
  }

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!loginData.email || !loginData.password) {
      setError(t('auth.errors.fillAllFields', 'Please fill in all fields'));
      return;
    }
    if (captchaRequired && !captchaToken) {
      setError(t('auth.errors.captchaRequired', 'Please complete the captcha.'));
      return;
    }
    setIsLoading(true);
    setError(null);
    try {
      const { error: signInError } = await signIn(
        loginData.email,
        loginData.password,
        captchaToken ?? undefined,
      );
      if (signInError) {
        const message = errorMessage(signInError);
        // Turnstile tokens are single-use — refresh for the next attempt.
        resetCaptcha();
        if (message?.includes('Invalid login credentials')) {
          setError(t('auth.errors.invalidCredentials', 'Invalid email or password.'));
        } else if (message?.includes('Email not confirmed')) {
          setError(
            t('auth.errors.emailNotConfirmed', 'Please confirm your email before signing in.'),
          );
        } else {
          setError(message);
        }
      } else {
        toast({ title: t('auth.welcomeBack', 'Welcome back!') });
        navigate(redirectTo);
      }
    } catch {
      setError(t('auth.errors.unexpected', 'An unexpected error occurred. Please try again.'));
    } finally {
      setIsLoading(false);
    }
  };

  const handleForgot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!loginData.email) {
      setError(t('auth.errors.emailRequired', 'Email is required'));
      return;
    }
    if (captchaRequired && !captchaToken) {
      setError(t('auth.errors.captchaRequired', 'Please complete the captcha.'));
      return;
    }
    setIsLoading(true);
    setError(null);
    const { error: resetError } = await resetPassword(loginData.email, captchaToken ?? undefined);
    setIsLoading(false);
    if (resetError) {
      resetCaptcha();
      setError(errorMessage(resetError));
    } else {
      setResetSent(true);
    }
  };

  if (mode === 'signup') {
    return (
      <div className="min-h-screen bg-background py-12">
        <PageContainer flush>
          <AnimatePresence mode="wait">
            <motion.div
              key="signup"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={tweens.fast}
            >
              <Signup
                onBack={() => setMode('signin')}
                redirectTo={redirectTo}
                onSubmitStart={() => setCreatingAccount(true)}
              />
            </motion.div>
          </AnimatePresence>
        </PageContainer>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      <PageContainer>
        <div
          className="flex items-center justify-center"
          style={{ minHeight: 'calc(100vh - 6rem)' }}
        >
          <AnimatePresence mode="wait">
            <motion.div
              key={mode}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={tweens.fast}
            >
              <Card>
                <CardHeader>
                  <div className="flex flex-col gap-4">
                    {/* The logo is the wordmark alone (Brand Guidelines §03:
                        "It carries no symbol, no container and no colour").
                        This was a lucide heart beside "Queer Guide" in Space
                        Grotesk — a symbol the brand does not own, and the wrong
                        case: §03 is always lowercase, always with the dot. */}
                    <div className="flex items-center justify-center">
                      <Wordmark className="text-title text-foreground" />
                    </div>
                    {/* The card is the whole page, so its title is the page's h1. */}
                    <CardTitle as="h1">
                      {mode === 'forgot'
                        ? t('auth.resetPassword', 'Reset password')
                        : t('auth.welcomeBack', 'Welcome back')}
                    </CardTitle>
                    <CardDescription>
                      {mode === 'forgot'
                        ? t('auth.forgotBlurb', "We'll email you a reset link.")
                        : t('auth.signinBlurb', 'Sign in to continue')}
                    </CardDescription>
                  </div>
                </CardHeader>

                <CardContent>
                  <div className="flex flex-col gap-6">
                    {error && (
                      <Alert variant="destructive" role="alert">
                        <AlertDescription>{error}</AlertDescription>
                      </Alert>
                    )}

                    {mode === 'signin' && (
                      <>
                        <PasskeyButton mode="signin" />
                        {OAUTH_ENABLED && <OAuthButtons onError={setError} />}
                        <div className="flex items-center gap-4" role="separator">
                          <span className="h-px flex-1 bg-border-hairline" aria-hidden />
                          <span className="text-2xs uppercase tracking-label text-muted-foreground">
                            {t('auth.orWithEmail', 'Or with email')}
                          </span>
                          <span className="h-px flex-1 bg-border-hairline" aria-hidden />
                        </div>
                      </>
                    )}

                    {resetSent ? (
                      <Alert>
                        <AlertDescription>
                          {t('auth.resetSent', 'Check your email for a password reset link.')}
                        </AlertDescription>
                      </Alert>
                    ) : (
                      <form onSubmit={mode === 'forgot' ? handleForgot : handleLogin}>
                        <div className="flex flex-col gap-4">
                          <FloatingInput
                            label={t('auth.fields.email', 'Email')}
                            type="email"
                            autoComplete="email"
                            value={loginData.email}
                            onChange={(e) => setLoginData({ ...loginData, email: e.target.value })}
                            disabled={isLoading}
                            className="rounded-element"
                            required
                          />

                          {mode === 'signin' && (
                            <div className="flex flex-col gap-2">
                              <div className="flex justify-between items-center">
                                <Label htmlFor="password">
                                  {t('auth.fields.password', 'Password')}
                                </Label>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => {
                                    setMode('forgot');
                                    setError(null);
                                  }}
                                >
                                  {t('auth.forgotPassword', 'Forgot password?')}
                                </Button>
                              </div>
                              <div className="relative">
                                <Input
                                  id="password"
                                  type={showPassword ? 'text' : 'password'}
                                  autoComplete="current-password"
                                  value={loginData.password}
                                  onChange={(e) =>
                                    setLoginData({ ...loginData, password: e.target.value })
                                  }
                                  disabled={isLoading}
                                  className="rounded-element pe-12"
                                  required
                                />
                                {/* Inside the field, end-aligned. */}
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  className="absolute inset-y-0 end-0 my-auto"
                                  onClick={() => setShowPassword(!showPassword)}
                                  disabled={isLoading}
                                  aria-label={
                                    showPassword
                                      ? t('auth.hidePassword', 'Hide password')
                                      : t('auth.showPassword', 'Show password')
                                  }
                                >
                                  {showPassword ? (
                                    <EyeOff className="w-4 h-4" />
                                  ) : (
                                    <Eye className="w-4 h-4" />
                                  )}
                                </Button>
                              </div>
                            </div>
                          )}

                          {captcha}

                          <Button
                            type="submit"
                            disabled={isLoading || (captchaRequired && !captchaToken)}
                          >
                            {isLoading && <TrackLoader size={16} className="mr-2" />}
                            {mode === 'forgot'
                              ? t('auth.sendResetLink', 'Send reset link')
                              : t('auth.signIn', 'Sign in')}
                          </Button>
                        </div>
                      </form>
                    )}

                    <div className="text-center pt-4">
                      {mode === 'forgot' ? (
                        <Button
                          variant="ghost"
                          onClick={() => {
                            setMode('signin');
                            setError(null);
                            setResetSent(false);
                          }}
                        >
                          <span className="text-sm text-muted-foreground">
                            {t('auth.backToSignIn', 'Back to sign in')}
                          </span>
                        </Button>
                      ) : (
                        <Button variant="ghost" onClick={() => setMode('signup')}>
                          <span className="text-sm text-muted-foreground">
                            {t('auth.noAccount', "Don't have an account? Create one")}
                          </span>
                        </Button>
                      )}
                    </div>
                  </div>
                </CardContent>
              </Card>
            </motion.div>
          </AnimatePresence>
        </div>
      </PageContainer>
    </div>
  );
}
