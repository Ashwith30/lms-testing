import React, { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { Button } from '../../components/ui/Button';
import { authService } from '../../services/authService';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { Logo } from '../../components/ui/Logo';
import { ArrowLeft, Mail, Lock, Eye, EyeOff } from 'lucide-react';
import phoneticLogoFull from '../../assets/phonetic-logo-full.png';

export const StudentLogin = () => {
  const [studentId, setStudentId] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  const navigate = useNavigate();
  const { login } = useAuth();
  const { toast } = useToast();

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    try {
      const user = await authService.login(studentId, password, 'student');
      if (user && user.role === 'student') {
        login(user);
        navigate('/student/dashboard');
      } else {
        authService.logout();
        toast('Authorized students only', 'error');
      }
    } catch (error: any) {
      toast(error?.message || 'Invalid credentials', 'error');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-white flex">
      {/* Left branding panel */}
      <div
        className="hidden lg:flex lg:w-[48%] relative overflow-hidden items-center justify-center"
        style={{ background: 'linear-gradient(160deg, #f0f9ff 0%, #e0f2fe 35%, #bae6fd 75%, #f0f9ff 100%)' }}
      >
        {/* Large decorative curved blobs */}
        <div
          className="absolute -bottom-32 -left-32 w-[500px] h-[500px] rounded-full"
          style={{ background: 'rgba(125, 211, 252, 0.4)' }}
        />
        <div
          className="absolute -top-20 -right-20 w-[350px] h-[350px] rounded-full"
          style={{ background: 'rgba(186, 230, 253, 0.5)' }}
        />
        <div
          className="absolute bottom-20 right-10 w-[200px] h-[200px] rounded-full"
          style={{ background: 'rgba(147, 197, 253, 0.35)' }}
        />

        {/* Logo + tagline */}
        <div className="relative z-10 flex flex-col items-center px-8 w-full max-w-[480px]">
          <img
            src={phoneticLogoFull}
            alt="Phonetic"
            className="w-[340px] max-w-[90%] max-h-[360px] xl:max-h-[400px] object-contain drop-shadow-sm"
          />
          <div className="mt-8 flex items-center gap-3 text-[13px] font-bold tracking-[0.22em] text-[#12396d] uppercase">
            <span>Learn</span>
            <span className="w-1.5 h-1.5 rounded-full bg-[#1e4e8c]" />
            <span>Practice</span>
            <span className="w-1.5 h-1.5 rounded-full bg-[#1e4e8c]" />
            <span>Grow</span>
          </div>
        </div>
      </div>

      {/* Right form panel */}
      <div className="flex-1 flex flex-col justify-center px-6 sm:px-12 lg:px-16 xl:px-20 py-12">
        <div className="w-full max-w-[420px] mx-auto lg:mx-0">
          {/* Back link */}
          <Link to="/" className="inline-flex items-center gap-1.5 text-[13px] text-slate-400 hover:text-slate-600 mb-10 transition-colors">
            <ArrowLeft className="h-4 w-4" />
            Back to home
          </Link>

          {/* Mobile logo */}
          <div className="lg:hidden mb-8">
            <Logo size="md" />
          </div>

          {/* Heading */}
          <h1 className="text-[28px] font-bold text-slate-900 tracking-tight mb-2">
            Student sign in
          </h1>
          <p className="text-[15px] text-slate-400 mb-8 leading-relaxed">
            Enter your roll no or email and password to continue.
          </p>

          <form className="space-y-5" onSubmit={handleLogin}>
            {/* Roll No / Email field */}
            <div>
              <label className="block text-[13px] font-semibold text-slate-600 mb-2">
                Roll No or Email
              </label>
              <div className="relative">
                <div className="absolute left-0 top-0 bottom-0 w-11 flex items-center justify-center pointer-events-none">
                  <Mail className="h-4 w-4 text-slate-400" />
                </div>
                <input
                  type="text"
                  required
                  value={studentId}
                  onChange={e => setStudentId(e.target.value)}
                  placeholder="e.g. 21CS001 or ashwith@example.com"
                  className="w-full h-12 pl-11 pr-4 rounded-xl border border-slate-200 bg-white text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400 transition-all"
                />
              </div>
            </div>

            {/* Password field */}
            <div>
              <label className="block text-[13px] font-semibold text-slate-600 mb-2">
                Password
              </label>
              <div className="relative">
                <div className="absolute left-0 top-0 bottom-0 w-11 flex items-center justify-center pointer-events-none">
                  <Lock className="h-4 w-4 text-slate-400" />
                </div>
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full h-12 pl-11 pr-12 rounded-xl border border-slate-200 bg-white text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400 transition-all"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-0 top-0 bottom-0 w-12 flex items-center justify-center text-slate-400 hover:text-slate-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded-r-xl transition-colors"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {/* Sign in button */}
            <Button
              type="submit"
              className="w-full !h-12 !rounded-xl !text-[15px] !font-semibold !shadow-lg !shadow-blue-500/20 hover:!shadow-blue-500/30"
              isLoading={isLoading}
            >
              Sign in
            </Button>
          </form>

          {/* Bottom link */}
          <div className="mt-8 text-center text-[14px]">
            <span className="text-slate-400">
              New here?{' '}
              <Link to="/student/register" className="font-semibold text-blue-600 hover:text-blue-700 transition-colors">
                Create account
              </Link>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};

