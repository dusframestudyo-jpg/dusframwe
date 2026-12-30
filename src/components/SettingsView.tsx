import { CheckCircle2, Lock, Server } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { changePanelPassword, formatBytes, formatUptime } from '../api';
import type { AuthStatus, StorageStats } from '../types';

interface SettingsViewProps {
  authStatus: AuthStatus | null;
  stats: StorageStats | null;
}

export function SettingsView({ authStatus, stats }: SettingsViewProps) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  async function handleChange(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (newPassword.length < 6) {
      setError('Yeni şifre en az 6 karakter olmalıdır.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Yeni şifreler eşleşmiyor.');
      return;
    }

    setBusy(true);
    try {
      await changePanelPassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setSuccess('Panel şifresi güncellendi. Diğer eski oturumlar kapatıldı.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Şifre değiştirilemedi.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="max-w-2xl space-y-10">
      {/* Server & Persistence Status */}
      <section className="rounded-xl border border-[#1F242D] bg-[#0E1116] p-6">
        <div className="flex items-center gap-2.5 mb-5">
          <Server className="w-4 h-4 text-[#FF5C35]" />
          <h2 className="text-base font-semibold text-white">Sunucu ve Kalıcı Depolama</h2>
        </div>
        <div className="grid sm:grid-cols-3 gap-6 text-sm">
          <div>
            <p className="text-xs text-[#8A94A6] mb-1">Çalışma Süresi</p>
            <p className="font-mono text-white tabular-nums">
              {stats ? formatUptime(stats.uptimeSec) : '—'}
            </p>
          </div>
          <div>
            <p className="text-xs text-[#8A94A6] mb-1">Referans Videolar</p>
            <p className="font-mono text-white tabular-nums">
              {stats ? formatBytes(stats.uploadsBytes) : '—'}
            </p>
          </div>
          <div>
            <p className="text-xs text-[#8A94A6] mb-1">Üretilen MP4 Dosyaları</p>
            <p className="font-mono text-white tabular-nums">
              {stats ? formatBytes(stats.outputsBytes) : '—'}
            </p>
          </div>
        </div>
        <p className="mt-5 pt-4 border-t border-[#1F242D] text-xs text-[#8A94A6] leading-relaxed">
          Sunucu yeniden başlasa bile şifre kaydınız, oturumlarınız, yüklediğiniz videolar ve
          yarıda kalan üretim işleriniz diskte korunur ve otomatik devam eder.
        </p>
      </section>

      {/* Password Management */}
      <section className="rounded-xl border border-[#1F242D] bg-[#0E1116] p-6">
        <div className="flex items-center gap-2.5 mb-5">
          <Lock className="w-4 h-4 text-[#FF5C35]" />
          <h2 className="text-base font-semibold text-white">Panel Şifresi</h2>
        </div>

        {authStatus?.envManaged ? (
          <p className="text-sm text-[#A0A8B8] leading-relaxed">
            Şifreniz <span className="font-mono text-white">PANEL_PASSWORD</span> ortam değişkeni
            ile yönetiliyor. Değiştirmek için barındırma ayarlarındaki Gizli Anahtarlar (Secrets)
            bölümünü güncelleyebilirsiniz.
          </p>
        ) : (
          <form onSubmit={handleChange} className="space-y-4">
            <div>
              <label htmlFor="cur-pw" className="block text-xs text-[#A0A8B8] mb-1.5">
                Mevcut Şifre
              </label>
              <input
                id="cur-pw"
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                required
                className="w-full h-10 px-3.5 rounded-lg bg-[#111419] border border-[#252B36] text-sm text-white focus:border-[#FF5C35] focus:outline-none"
              />
            </div>
            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="new-pw" className="block text-xs text-[#A0A8B8] mb-1.5">
                  Yeni Şifre
                </label>
                <input
                  id="new-pw"
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  required
                  minLength={6}
                  className="w-full h-10 px-3.5 rounded-lg bg-[#111419] border border-[#252B36] text-sm text-white focus:border-[#FF5C35] focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="confirm-pw" className="block text-xs text-[#A0A8B8] mb-1.5">
                  Yeni Şifre (Tekrar)
                </label>
                <input
                  id="confirm-pw"
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                  minLength={6}
                  className="w-full h-10 px-3.5 rounded-lg bg-[#111419] border border-[#252B36] text-sm text-white focus:border-[#FF5C35] focus:outline-none"
                />
              </div>
            </div>

            {error && (
              <div className="text-xs text-[#FCA5A5] bg-[#2B1215] border border-[#5B2127] rounded-lg px-3.5 py-2.5">
                {error}
              </div>
            )}
            {success && (
              <div className="text-xs text-[#86EFAC] bg-[#0F2417] border border-[#1E4D31] rounded-lg px-3.5 py-2.5 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{success}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="h-10 px-5 rounded-lg bg-[#FF5C35] hover:bg-[#FF704D] disabled:opacity-60 text-white text-sm font-semibold transition-colors cursor-pointer"
            >
              {busy ? 'Güncelleniyor...' : 'Şifreyi Güncelle'}
            </button>
          </form>
        )}
      </section>
    </div>
  );
}
