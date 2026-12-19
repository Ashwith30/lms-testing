import React, { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Input } from '../../components/ui/Input';
import { Button } from '../../components/ui/Button';
import { authService } from '../../services/authService';
import { organizationService } from '../../services/organizationService';
import { useToast } from '../../context/ToastContext';
import { Logo } from '../../components/ui/Logo';
import { ArrowLeft, Eye, EyeOff } from 'lucide-react';
import phoneticLogoFull from '../../assets/phonetic-logo-full.png';

export const StudentRegister = () => {
  const navigate = useNavigate();
  const { toast } = useToast();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [college, setCollege] = useState('');
  const [selectedInstId, setSelectedInstId] = useState<string>('');
  const [rollNo, setRollNo] = useState('');
  const [department, setDepartment] = useState('');
  const [batch, setBatch] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  // Dynamic discovery lists
  const [institutionsList, setInstitutionsList] = useState<{ id: string; name: string }[]>([]);
  const [departmentList, setDepartmentList] = useState<{ id: string; name: string; code: string }[]>([]);
  const [batchList, setBatchList] = useState<{ id: string; name: string }[]>([]);

  useEffect(() => {
    organizationService.getPublicInstitutions()
      .then(list => setInstitutionsList(list))
      .catch(err => console.error('Failed to load institutions list', err));
  }, []);

  const handleSelectInstitution = async (instId: string) => {
    setSelectedInstId(instId);
    setDepartment('');
    setBatch('');
    setDepartmentList([]);
    setBatchList([]);

    const found = institutionsList.find(i => i.id === instId);
    if (found) {
      setCollege(found.name);
      try {
        const depts = await organizationService.getPublicDepartments(instId);
        setDepartmentList(depts);
      } catch (err) {
        console.error('Failed to load departments', err);
      }
    } else {
      setCollege('');
    }
  };

  const handleSelectDepartment = async (deptNameOrCode: string) => {
    setDepartment(deptNameOrCode);
    setBatch('');
    setBatchList([]);

    const found = departmentList.find(d => d.name === deptNameOrCode || d.code === deptNameOrCode);
    if (found) {
      try {
        const batches = await organizationService.getPublicBatches(found.id);
        setBatchList(batches);
      } catch (err) {
        console.error('Failed to load batches', err);
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name || !email || !college || !rollNo || !department || !batch || !password) {
      toast('Please fill all fields', 'error');
      return;
    }

    setIsLoading(true);
    try {
      await authService.registerStudent({
        name,
        email,
        studentId: rollNo,
        rollNo,
        college,
        department,
        batch,
        password,
        institutionId: selectedInstId || undefined,
      } as any);
      toast('Registration successful. Please log in.', 'success');
      navigate('/student/login');
    } catch (err: any) {
      toast(err.message || 'Failed to register', 'error');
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
        <div className="w-full max-w-[460px] mx-auto lg:mx-0">
          <Link to="/student/login" className="inline-flex items-center gap-1.5 text-[13px] text-slate-400 hover:text-slate-600 mb-6 transition-colors">
            <ArrowLeft className="h-4 w-4" />
            Back to login
          </Link>

          <div className="lg:hidden mb-6">
            <Logo size="md" />
          </div>

          <h1 className="text-[28px] font-bold text-slate-900 tracking-tight mb-1">Create student account</h1>
          <p className="text-[15px] text-slate-400 mb-6 leading-relaxed">Fill in your details to start learning and taking tests.</p>

          <form className="space-y-4" onSubmit={handleSubmit}>
            <Input
              label="Full name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="John Doe"
              required
            />

            <Input
              label="Email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="john@example.com"
              required
            />

            {/* College Selection */}
            {institutionsList.length > 0 ? (
              <div className="space-y-1">
                <label className="block text-xs font-semibold text-slate-700">
                  College / Institution <span className="text-red-500">*</span>
                </label>
                <select
                  value={selectedInstId}
                  onChange={(e) => handleSelectInstitution(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-xs font-medium text-slate-900 bg-slate-50 hover:bg-slate-100/80 focus:bg-white border border-slate-200 rounded-xl outline-none focus:border-blue-500 focus:ring-3 focus:ring-blue-500/15 transition-all"
                  required
                >
                  <option value="">-- Select Your College --</option>
                  {institutionsList.map((inst) => (
                    <option key={inst.id} value={inst.id}>
                      {inst.name}
                    </option>
                  ))}
                  <option value="OTHER">Other (Enter Manually)</option>
                </select>
                {selectedInstId === 'OTHER' && (
                  <Input
                    label="Custom College Name"
                    type="text"
                    value={college}
                    onChange={(e) => setCollege(e.target.value)}
                    placeholder="Enter full college name"
                    required
                  />
                )}
              </div>
            ) : (
              <Input
                label="College"
                type="text"
                value={college}
                onChange={(e) => setCollege(e.target.value)}
                placeholder="e.g. Apex Institute of Technology"
                required
              />
            )}

            <div className="grid grid-cols-2 gap-3">
              <Input
                label="Roll No"
                type="text"
                value={rollNo}
                onChange={(e) => setRollNo(e.target.value)}
                placeholder="e.g. 21CS001"
                required
              />

              {departmentList.length > 0 ? (
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-slate-700">
                    Department <span className="text-red-500">*</span>
                  </label>
                  <select
                    value={department}
                    onChange={(e) => handleSelectDepartment(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-xs font-medium text-slate-900 bg-slate-50 hover:bg-slate-100/80 focus:bg-white border border-slate-200 rounded-xl outline-none focus:border-blue-500 focus:ring-3 focus:ring-blue-500/15 transition-all"
                    required
                  >
                    <option value="">-- Dept --</option>
                    {departmentList.map((d) => (
                      <option key={d.id} value={d.code || d.name}>
                        {d.code ? `${d.code} - ${d.name}` : d.name}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <Input
                  label="Department"
                  type="text"
                  value={department}
                  onChange={(e) => setDepartment(e.target.value)}
                  placeholder="CSE"
                  required
                />
              )}
            </div>

            {batchList.length > 0 ? (
              <div className="space-y-1">
                <label className="block text-xs font-semibold text-slate-700">
                  Batch <span className="text-red-500">*</span>
                </label>
                <select
                  value={batch}
                  onChange={(e) => setBatch(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-xs font-medium text-slate-900 bg-slate-50 hover:bg-slate-100/80 focus:bg-white border border-slate-200 rounded-xl outline-none focus:border-blue-500 focus:ring-3 focus:ring-blue-500/15 transition-all"
                  required
                >
                  <option value="">-- Select Batch --</option>
                  {batchList.map((b) => (
                    <option key={b.id} value={b.name}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <Input
                label="Batch year"
                type="text"
                value={batch}
                onChange={(e) => setBatch(e.target.value)}
                placeholder="2026"
                required
              />
            )}

            <Input
              label="Password"
              type={showPassword ? 'text' : 'password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 8 characters (letters & numbers)"
              minLength={8}
              required
              rightElement={
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="text-slate-400 hover:text-slate-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded p-1 transition-colors"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              }
            />

            <Button
              type="submit"
              className="w-full !h-12 !rounded-xl !text-[15px] !font-semibold !shadow-lg !shadow-blue-500/20 hover:!shadow-blue-500/30 cursor-pointer"
              isLoading={isLoading}
            >
              Create student account
            </Button>
          </form>

          <div className="mt-6 text-center text-[13px] text-slate-400">
            Already registered?{' '}
            <Link to="/student/login" className="font-semibold text-blue-600 hover:text-blue-700">
              Sign in
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
};
