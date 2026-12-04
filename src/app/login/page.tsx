'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/client';
import { DEMO_STAFF } from '@/lib/demo-data';
import { ROLE_LABELS } from '@/types/domain';
import { ShieldCheck, Layers, ArrowRight, AlertCircle } from 'lucide-react';

export default function LoginPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const configured = isSupabaseConfigured();

  const handleGoogleOAuth = async () => {
    setError(null);
    if (!configured) {
      setError('Chưa cấu hình NEXT_PUBLIC_SUPABASE_URL và NEXT_PUBLIC_SUPABASE_ANON_KEY trong .env.local. Bạn có thể dùng Chế độ Demo bên dưới.');
      return;
    }
    setLoading(true);
    const supabase = createClient();
    const basePath = process.env.NEXT_PUBLIC_BASE_PATH || '';
    const { error: authError } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: `${window.location.origin}${basePath}/auth/callback`,
      },
    });
    if (authError) {
      setError(authError.message);
      setLoading(false);
    }
  };

  const handleDemoLogin = (staffId: string) => {
    localStorage.setItem('demo_user_id', staffId);
    router.push('/');
  };

  return (
    <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4">
      <div className="max-w-md w-full bg-white rounded-2xl shadow-2xl overflow-hidden border border-slate-200">
        <div className="bg-gradient-to-r from-slate-900 to-slate-800 p-6 text-white">
          <div className="flex items-center gap-3 mb-2">
            <div className="p-2 bg-amber-500 rounded-xl text-slate-950">
              <Layers className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight">GạchViệt Branch OS</h1>
              <p className="text-xs text-slate-300">Vận hành Chi nhánh Bán Gạch Ốp Tường</p>
            </div>
          </div>
        </div>

        <div className="p-6 space-y-5">
          {error && (
            <div className="flex items-start gap-2.5 p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div>
            <button
              onClick={handleGoogleOAuth}
              disabled={loading}
              className="w-full flex items-center justify-center gap-3 py-3 px-4 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 font-semibold transition shadow-sm cursor-pointer disabled:opacity-50"
            >
              <svg className="w-5 h-5" viewBox="0 0 24 24">
                <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
                <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
              </svg>
              {loading ? 'Đang chuyển hướng OAuth...' : 'Đăng nhập bằng Google (OAuth)'}
            </button>
            <p className="mt-2 text-xs text-center text-slate-500">
              {configured
                ? 'Đã kết nối Supabase Auth — Phân quyền tự động theo tài khoản.'
                : 'Chưa gắn .env.local Supabase — Dùng Chế độ Demo bên dưới để trải nghiệm ngay.'}
            </p>
          </div>

          <div className="border-t border-slate-200 pt-4">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-500 mb-3">
              <ShieldCheck className="w-4 h-4 text-amber-600" />
              <span>Truy cập nhanh Demo theo Vai trò (RBAC)</span>
            </div>
            <div className="space-y-2">
              {DEMO_STAFF.filter((s) => s.id !== 'u-sales-2').map((staff) => (
                <button
                  key={staff.id}
                  onClick={() => handleDemoLogin(staff.id)}
                  className="w-full flex items-center justify-between p-3 rounded-xl border border-slate-200 hover:border-amber-500 hover:bg-amber-50/50 transition text-left cursor-pointer"
                >
                  <div>
                    <div className="text-sm font-semibold text-slate-800">{staff.full_name}</div>
                    <div className="text-xs text-slate-500">{ROLE_LABELS[staff.role]}</div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-slate-400" />
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
