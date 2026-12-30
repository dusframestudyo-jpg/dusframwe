import { Lock, ArrowRight, Eye, EyeOff, Film } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { loginWithPassword, setupInitialPassword } from '../api';

interface AuthScreenProps {
  configured: boolean;
  envManaged: boolean;
  onAuthenticated: () => void;
}

export function AuthScreen({ configured, envManaged, onAuthenticated }: AuthScreenProps) {
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [imgFailed, setImgFailed] = useState(false);

  const isSetupMode = !configured && !envManaged;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (isSetupMode) {
      if (password.length < 6) {
        setError('Şifre en az 6 karakter olmalıdır.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Girilen şifreler birbiriyle eşleşmiyor.');
        return;
      }
    } else if (!password.trim()) {
      setError('Lütfen panel şifresini girin.');
      return;
    }

    setSubmitting(true);
    try {
      if (isSetupMode) {
        await setupInitialPassword(password);
      } else {
        await loginWithPassword(password);
      }
      onAuthenticated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Giriş yapılamadı.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen w-full bg-[#090B0E] text-[#F3F5F8] grid lg:grid-cols-12 items-stretch">
      {/* Left Studio Visual Column */}
      <div className="hidden lg:flex lg:col-span-7 relative overflow-hidden bg-[#0E1116] border-r border-[#1F242D]">
        {!imgFailed ? (
          <img
            src="/src/assets/images/studio_backdrop_1798555390585.jpg"
            alt="KareStüdyo video kurgu odası"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="h-full w-full object-cover opacity-80"
          />
        ) : (
          <div className="h-full w-full bg-gradient-to-br from-[#0B0E14] via-[#131820] to-[#1D1210] flex items-center justify-center">
            <Film className="w-20 h-20 text-[#FF5C35]/40" />
          </div>
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-[#090B0E] via-[#090B0E]/45 to-transparent" />
        <div className="absolute bottom-0 left-0 right-0 p-12 max-w-2xl">
          <p className="font-mono text-xs tracking-wide text-[#FF5C35] mb-3">
            KARESTÜDYO
          </p>
          <h1 className="text-4xl font-semibold tracking-tight leading-tight text-white mb-4">
            Referans videoyu çöz, özgün viral kurguyu kodla üret.
          </h1>
          <p className="text-[15px] leading-relaxed text-[#C4CBD8]">
            Videonu yükle; kanca, ritim ve sahne mantığı analiz edilsin. Ardından tamamen kod tabanlı
            hareketli grafikler ve özgün ses senteziyle yayına hazır MP4 indir.
          </p>
        </div>
      </div>

      {/* Right Password Panel Column */}
      <div className="lg:col-span-5 flex flex-col justify-center px-6 py-12 sm:px-12 lg:px-16">
        <div className="w-full max-w-sm mx-auto">
          <div className="mb-10">
            <span className="font-display text-2xl font-bold tracking-tight text-white">
              KareStüdyo
            </span>
            <p className="text-sm text-[#A0A8B8] mt-2 leading-relaxed">
              {isSetupMode
                ? 'İlk kurulum: panelinizi korumak için bir yönetici şifresi belirleyin. Bu şifre sunucu yeniden başlasa da saklanır.'
                : 'Üretim paneline ve video arşivinize erişmek için şifrenizi girin.'}
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label
                htmlFor="panel-password"
                className="block text-xs font-medium text-[#A0A8B8] mb-2"
              >
                {isSetupMode ? 'Yeni Panel Şifresi' : 'Panel Şifresi'}
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-[#6E7788] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="panel-password"
                  type={showPass ? 'text' : 'password'}
                  autoComplete={isSetupMode ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="En az 6 karakter"
                  className="w-full h-11 pl-10 pr-11 rounded-lg bg-[#111419] border border-[#252B36] text-sm text-white placeholder-[#596272] focus:border-[#FF5C35] focus:outline-none transition-colors"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPass((v) => !v)}
                  aria-label={showPass ? 'Şifreyi gizle' : 'Şifreyi göster'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-[#6E7788] hover:text-white transition-colors"
                >
                  {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {isSetupMode && (
              <div>
                <label
                  htmlFor="panel-password-confirm"
                  className="block text-xs font-medium text-[#A0A8B8] mb-2"
                >
                  Şifreyi Tekrar Girin
                </label>
                <input
                  id="panel-password-confirm"
                  type={showPass ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Şifreyi doğrulayın"
                  className="w-full h-11 px-3.5 rounded-lg bg-[#111419] border border-[#252B36] text-sm text-white placeholder-[#596272] focus:border-[#FF5C35] focus:outline-none transition-colors"
                  required
                />
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="text-xs text-[#FCA5A5] bg-[#2B1215] border border-[#5B2127] rounded-lg px-3.5 py-2.5"
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full h-11 rounded-lg bg-[#FF5C35] hover:bg-[#FF704D] disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <span>
                {submitting
                  ? 'Doğrulanıyor...'
                  : isSetupMode
                    ? 'Şifreyi Kaydet ve Panele Gir'
                    : 'Panele Giriş Yap'}
              </span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>

          <p className="mt-8 pt-6 border-t border-[#1F242D] text-xs text-[#6E7788] leading-relaxed">
            Tüm yüklenen videolar, üretim kayıtları ve ayarlar sunucu diskinde kalıcı olarak
            saklanır.
          </p>
        </div>
      </div>
    </div>
  );
}
