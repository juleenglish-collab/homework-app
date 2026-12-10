import React, { useState, useEffect, useRef } from 'react';
import { initializeApp } from 'firebase/app';
import { getAuth, signInAnonymously, signInWithCustomToken, onAuthStateChanged } from 'firebase/auth';
import { getFirestore, doc, setDoc, collection, onSnapshot, updateDoc } from 'firebase/firestore';
import {
  BookOpen, Headphones, PenTool, FileText, Camera, Trash2, RefreshCw,
  Lock, Unlock, Calendar, Clock, Bell, Settings, ShieldCheck,
  ChevronLeft, ChevronRight, X, Image as ImageIcon, Sparkles, UserCheck, Eye
} from 'lucide-react';

// ==========================================
// 1. Firebase 초기화 및 설정
// ==========================================
const firebaseConfig = typeof __firebase_config !== 'undefined' ? JSON.parse(__firebase_config) : {
  apiKey: "AIzaSyBNMPQ1m49zYN-rzd0H5I8K4vSZYz4d0tM",
  authDomain: "homework-check-c1e82.firebaseapp.com",
  projectId: "homework-check-c1e82",
  storageBucket: "homework-check-c1e82.firebasestorage.app",
  messagingSenderId: "624356798026",
  appId: "1:624356798026:web:74c24cb5dcd59099b000b3",
  measurementId: "G-S8QFEBR7DX"
};
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const appId = typeof __app_id !== 'undefined' ? __app_id : 'homework-tracker-default';

// ==========================================
// 2. 상수 및 유틸리티 함수
// ==========================================
const STUDENTS = ['유담', '서린', '승현', '은서'];
const SUBJECTS = [
  { id: 'vocab', name: '단어', icon: BookOpen, color: 'text-blue-600', bg: 'bg-blue-50', border: 'border-blue-200' },
  { id: 'listening', name: '듣기', icon: Headphones, color: 'text-purple-600', bg: 'bg-purple-50', border: 'border-purple-200' },
  { id: 'grammar', name: '문법', icon: PenTool, color: 'text-amber-600', bg: 'bg-amber-50', border: 'border-amber-200' },
  { id: 'reading', name: '독해', icon: FileText, color: 'text-emerald-600', bg: 'bg-emerald-50', border: 'border-emerald-200' },
];

// 12/10 ~ 1/3 날짜 배열 생성 (해빗 트래커용)
const generateTrackerDates = () => {
  const dates = [];
  for (let d = 10; d <= 31; d++) {
    dates.push(`12-${String(d).padStart(2, '0')}`);
  }
  for (let d = 1; d <= 3; d++) {
    dates.push(`01-${String(d).padStart(2, '0')}`);
  }
  return dates;
};
const TRACKER_DATES = generateTrackerDates();

// 이미지 압축 함수 (Firestore 저장 용량 제한 대응 및 빠른 로딩)
const compressImage = (file) => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = (event) => {
      const img = new Image();
      img.src = event.target.result;
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const MAX_WIDTH = 800;
        const scaleSize = MAX_WIDTH / img.width;
        canvas.width = img.width > MAX_WIDTH ? MAX_WIDTH : img.width;
        canvas.height = img.width > MAX_WIDTH ? img.height * scaleSize : img.height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.65);
        resolve(dataUrl);
      };
      img.onerror = (err) => reject(err);
    };
    reader.onerror = (err) => reject(err);
  });
};

// 현재 시각 포맷팅 (정확한 업로드 시간 표기용)
const formatExactTime = (timestamp) => {
  const date = new Date(timestamp);
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const min = String(date.getMinutes()).padStart(2, '0');
  const sec = String(date.getSeconds()).padStart(2, '0');
  return `${yyyy}.${mm}.${dd} ${hh}:${min}:${sec}`;
};

// 5일 보관 만료 여부 및 남은 시간 계산
const getRetentionInfo = (uploadedAt) => {
  const FIVE_DAYS_MS = 5 * 24 * 60 * 60 * 1000;
  const elapsed = Date.now() - uploadedAt;
  const remaining = FIVE_DAYS_MS - elapsed;
  if (remaining <= 0) return { expired: true, text: '폐기됨' };
  const days = Math.floor(remaining / (24 * 60 * 60 * 1000));
  const hours = Math.floor((remaining % (24 * 60 * 60 * 1000)) / (60 * 60 * 1000));
  return { expired: false, text: `${days}일 ${hours}시간 후 자동 폐기` };
};

// ==========================================
// 3. 메인 애플리케이션 컴포넌트
// ==========================================
export default function App() {
  const [user, setUser] = useState(null);
  const [profiles, setProfiles] = useState({});
  const [submissions, setSubmissions] = useState({});
  const [adminConfig, setAdminConfig] = useState({
    adminPin: '0000',
    pin: '0000',
    subjectFrequency: { vocab: 'daily', listening: 'daily', grammar: 'every2days', reading: 'every2days' },
    studentSubjectFrequency: {},
    regularAlarm: {
      enabled: true,
      time: '18:00',
      enabled2: true,
      time2: '21:00',
      message: '오늘의 영어 숙제를 제출할 시간입니다!'
    }
  });

  const [viewMode, setViewMode] = useState('home');
  const [selectedStudent, setSelectedStudent] = useState(null);
  const [selectedDate, setSelectedDate] = useState('12-10');
  const [activeSubject, setActiveSubject] = useState('vocab');
  const [adminFreqStudent, setAdminFreqStudent] = useState('유담');
  const [newAdminPin, setNewAdminPin] = useState('');
  const [pinModal, setPinModal] = useState({ open: false, type: '', target: null });
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState('');

  const [toast, setToast] = useState(null);
  const [activeAlarmBanner, setActiveAlarmBanner] = useState(null);
  const [previewImage, setPreviewImage] = useState(null);
  const [adminDetailCell, setAdminDetailCell] = useState(null);

  const overwriteInputRef = useRef(null);
  const [overwriteTarget, setOverwriteTarget] = useState(null);

  const showToast = (msg, type = 'info') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3500);
  };

  // 1. Firebase 인증 초기화
  useEffect(() => {
    const initAuth = async () => {
      try {
        if (typeof __initial_auth_token !== 'undefined' && __initial_auth_token) {
          await signInWithCustomToken(auth, __initial_auth_token);
        } else {
          await signInAnonymously(auth);
        }
      } catch (err) {
        console.error('Auth error:', err);
      }
    };
    initAuth();
    const unsubscribe = onAuthStateChanged(auth, setUser);
    return () => unsubscribe();
  }, []);

  // 2. Firestore 실시간 데이터 구독
  useEffect(() => {
    if (!user) return;

    const unsubProfiles = onSnapshot(
      collection(db, 'artifacts', appId, 'public', 'data', 'student_profiles'),
      (snap) => {
        const data = {};
        snap.forEach((docSnap) => { data[docSnap.id] = docSnap.data(); });
        setProfiles(data);
      },
      (err) => console.error('Profiles snapshot error:', err)
    );

    const unsubSubmissions = onSnapshot(
      collection(db, 'artifacts', appId, 'public', 'data', 'homework_submissions'),
      (snap) => {
        const data = {};
        const FIVE_DAYS_MS = 5 * 24 * 60 * 60 * 1000;
        const now = Date.now();

        snap.forEach((docSnap) => {
          const docData = docSnap.data();
          let needsCleanup = false;
          const cleanedSubjects = { ...(docData.subjects || {}) };

          Object.keys(cleanedSubjects).forEach((subKey) => {
            const photos = cleanedSubjects[subKey] || [];
            const validPhotos = photos.filter((p) => (now - p.uploadedAt) < FIVE_DAYS_MS);
            if (validPhotos.length !== photos.length) {
              cleanedSubjects[subKey] = validPhotos;
              needsCleanup = true;
            }
          });

          data[docSnap.id] = { ...docData, subjects: cleanedSubjects };

          if (needsCleanup) {
            updateDoc(doc(db, 'artifacts', appId, 'public', 'data', 'homework_submissions', docSnap.id), {
              subjects: cleanedSubjects
            }).catch((e) => console.error('Auto cleanup error:', e));
          }
        });
        setSubmissions(data);
      },
      (err) => console.error('Submissions snapshot error:', err)
    );

    const unsubAdmin = onSnapshot(
      doc(db, 'artifacts', appId, 'public', 'data', 'admin_settings', 'config'),
      (docSnap) => {
        if (docSnap.exists()) {
          const docData = docSnap.data();
          const resolvedPin = String(docData.adminPin ?? docData.pin ?? '0000');
          setAdminConfig((prev) => ({
            ...prev,
            ...docData,
            adminPin: resolvedPin,
            pin: resolvedPin
          }));
        }
      },
      (err) => console.error('Admin config error:', err)
    );

    return () => {
      unsubProfiles();
      unsubSubmissions();
      unsubAdmin();
    };
  }, [user]);

  // 3. 실시간 알람 체크
  useEffect(() => {
    const checkAlarms = () => {
      const now = new Date();
      const currentHHMM = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
      const currentSec = now.getSeconds();

      if (currentSec <= 5) {
        const isFirstAlarmMatch =
          adminConfig.regularAlarm?.enabled && adminConfig.regularAlarm?.time === currentHHMM;
        const isSecondAlarmMatch =
          adminConfig.regularAlarm?.enabled2 && adminConfig.regularAlarm?.time2 === currentHHMM;

        if (isFirstAlarmMatch || isSecondAlarmMatch) {
          const orderLabel = isFirstAlarmMatch && isSecondAlarmMatch
            ? '정기'
            : isFirstAlarmMatch
            ? '1차 정기'
            : '2차 정기';
          setActiveAlarmBanner({
            title: `📢 ${orderLabel} 숙제 제출 알람 (${currentHHMM})`,
            message: adminConfig.regularAlarm.message || '숙제를 제출할 시간입니다!'
          });
        }
        if (selectedStudent && profiles[selectedStudent]?.personalAlarm?.enabled) {
          if (profiles[selectedStudent].personalAlarm.time === currentHHMM) {
            setActiveAlarmBanner({
              title: `⏰ ${selectedStudent} 학생 맞춤 알람`,
              message: `${selectedStudent}님, 설정해둔 숙제 제출 시간(${currentHHMM})이 되었습니다!`
            });
          }
        }
      }
    };

    const interval = setInterval(checkAlarms, 5000);
    return () => clearInterval(interval);
  }, [adminConfig, profiles, selectedStudent]);

  // ==========================================
  // 4. 비즈니스 로직 핸들러
  // ==========================================
  const getSubjectFrequency = (studentName, subjectId) => {
    return (
      adminConfig.studentSubjectFrequency?.[studentName]?.[subjectId] ||
      adminConfig.subjectFrequency?.[subjectId] ||
      'daily'
    );
  };

  const isSubjectRequiredOnDate = (studentName, subjectId, dateStr) => {
    const freq = getSubjectFrequency(studentName, subjectId);
    if (freq === 'daily') return true;
    const idx = TRACKER_DATES.indexOf(dateStr);
    if (idx === -1) return true;
    return idx % 2 === 0;
  };

  const getStudentDayStatus = (studentName, dateStr) => {
    const docId = `${studentName}_${dateStr}`;
    const record = submissions[docId];
    const requiredSubjects = SUBJECTS.filter((s) => isSubjectRequiredOnDate(studentName, s.id, dateStr));

    if (!record || !record.subjects) return 'waiting';

    let submittedCount = 0;
    requiredSubjects.forEach((sub) => {
      if (record.subjects[sub.id] && record.subjects[sub.id].length > 0) {
        submittedCount++;
      }
    });

    const anySubmitted = SUBJECTS.some((sub) => record.subjects[sub.id] && record.subjects[sub.id].length > 0);

    if (requiredSubjects.length > 0 && submittedCount >= requiredSubjects.length) {
      return 'completed';
    }
    if (submittedCount > 0 || anySubmitted) {
      return 'partial';
    }
    return 'waiting';
  };

  const handleStudentClick = (studentName) => {
    const profile = profiles[studentName];
    setPinInput('');
    setPinError('');
    if (!profile || !profile.pin) {
      setPinModal({ open: true, type: 'create', target: studentName });
    } else {
      setPinModal({ open: true, type: 'verify', target: studentName });
    }
  };

  const handlePinSubmit = async (e) => {
    e.preventDefault();
    if (pinInput.length !== 4 || !/^\d{4}$/.test(pinInput)) {
      setPinError('숫자 4자리를 정확히 입력해주세요.');
      return;
    }

    if (pinModal.type === 'create') {
      try {
        await setDoc(doc(db, 'artifacts', appId, 'public', 'data', 'student_profiles', pinModal.target), {
          name: pinModal.target,
          pin: pinInput,
          personalAlarm: profiles[pinModal.target]?.personalAlarm || { enabled: false, time: '21:00' }
        }, { merge: true });
        setSelectedStudent(pinModal.target);
        setViewMode('student');
        setPinModal({ open: false, type: '', target: null });
        showToast(`${pinModal.target} 학생의 4자리 비밀번호가 설정되었습니다!`, 'success');
      } catch (err) {
        setPinError('저장 중 오류가 발생했습니다.');
      }
    } else if (pinModal.type === 'verify') {
      const savedPin = profiles[pinModal.target]?.pin;
      if (pinInput === savedPin) {
        setSelectedStudent(pinModal.target);
        setViewMode('student');
        setPinModal({ open: false, type: '', target: null });
      } else {
        setPinError('비밀번호가 일치하지 않습니다.');
      }
    } else if (pinModal.type === 'admin') {
      const expectedAdminPin = String(adminConfig?.adminPin ?? adminConfig?.pin ?? '0000');
      if (String(pinInput) === expectedAdminPin) {
        setViewMode('admin');
        setPinModal({ open: false, type: '', target: null });
      } else {
        setPinError('관리자 비밀번호가 일치하지 않습니다.');
      }
    }
  };

  const handlePhotoUpload = async (e, subjectId) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0 || !selectedStudent || !user) return;

    showToast('사진을 처리하고 업로드하는 중입니다...', 'info');
    try {
      const newPhotos = [];
      for (const file of files) {
        const compressedDataUrl = await compressImage(file);
        newPhotos.push({
          id: `${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
          url: compressedDataUrl,
          uploadedAt: Date.now(),
          fileName: file.name
        });
      }

      const docId = `${selectedStudent}_${selectedDate}`;
      const existingDoc = submissions[docId] || { student: selectedStudent, date: selectedDate, subjects: {} };
      const existingPhotos = existingDoc.subjects?.[subjectId] || [];

      const updatedSubjects = {
        ...(existingDoc.subjects || {}),
        [subjectId]: [...existingPhotos, ...newPhotos]
      };

      await setDoc(doc(db, 'artifacts', appId, 'public', 'data', 'homework_submissions', docId), {
        student: selectedStudent,
        date: selectedDate,
        subjects: updatedSubjects,
        lastUpdated: Date.now()
      }, { merge: true });

      showToast(`${files.length}장의 사진이 제출되었습니다!`, 'success');
    } catch (err) {
      console.error(err);
      showToast('사진 업로드 중 오류가 발생했습니다.', 'error');
    }
    e.target.value = '';
  };

  const handleDeletePhoto = async (subjectId, photoIndex) => {
    if (!selectedStudent || !user) return;
    const docId = `${selectedStudent}_${selectedDate}`;
    const existingDoc = submissions[docId];
    if (!existingDoc) return;

    const updatedList = [...(existingDoc.subjects[subjectId] || [])];
    updatedList.splice(photoIndex, 1);

    try {
      await updateDoc(doc(db, 'artifacts', appId, 'public', 'data', 'homework_submissions', docId), {
        [`subjects.${subjectId}`]: updatedList,
        lastUpdated: Date.now()
      });
      showToast('사진이 삭제되었습니다.', 'info');
    } catch (err) {
      showToast('삭제 중 오류가 발생했습니다.', 'error');
    }
  };

  const triggerOverwrite = (subjectId, photoIndex) => {
    setOverwriteTarget({ subjectId, photoIndex });
    if (overwriteInputRef.current) {
      overwriteInputRef.current.click();
    }
  };

  const handleOverwriteFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file || !overwriteTarget || !selectedStudent) return;

    try {
      const compressedDataUrl = await compressImage(file);
      const docId = `${selectedStudent}_${selectedDate}`;
      const existingDoc = submissions[docId];
      const updatedList = [...(existingDoc.subjects[overwriteTarget.subjectId] || [])];

      updatedList[overwriteTarget.photoIndex] = {
        id: `${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
        url: compressedDataUrl,
        uploadedAt: Date.now(),
        fileName: file.name
      };

      await updateDoc(doc(db, 'artifacts', appId, 'public', 'data', 'homework_submissions', docId), {
        [`subjects.${overwriteTarget.subjectId}`]: updatedList,
        lastUpdated: Date.now()
      });

      showToast('사진이 새로운 이미지로 덮어씌워졌습니다!', 'success');
    } catch (err) {
      showToast('덮어쓰기 중 오류가 발생했습니다.', 'error');
    } finally {
      setOverwriteTarget(null);
      e.target.value = '';
    }
  };

  const savePersonalAlarm = async (enabled, time) => {
    if (!selectedStudent || !user) return;
    try {
      await setDoc(doc(db, 'artifacts', appId, 'public', 'data', 'student_profiles', selectedStudent), {
        personalAlarm: { enabled, time }
      }, { merge: true });
      showToast(enabled ? `개인 알람이 ${time}으로 설정되었습니다.` : '개인 알람이 해제되었습니다.', 'success');
    } catch (err) {
      showToast('알람 설정 저장 실패', 'error');
    }
  };

  const saveAdminSettings = async (newConfig) => {
    if (!user) return;
    try {
      const normalizedConfig = {
        ...newConfig,
        adminPin: String(newConfig.adminPin ?? newConfig.pin ?? '0000'),
        pin: String(newConfig.adminPin ?? newConfig.pin ?? '0000')
      };
      await setDoc(doc(db, 'artifacts', appId, 'public', 'data', 'admin_settings', 'config'), normalizedConfig, { merge: true });
      setAdminConfig(normalizedConfig);
      showToast('관리자 설정이 저장되었습니다.', 'success');
    } catch (err) {
      showToast('설정 저장 실패', 'error');
    }
  };

  const handleAdminPinChange = async () => {
    const cleaned = newAdminPin.replace(/\D/g, '');
    if (cleaned.length !== 4) {
      showToast('관리자 비밀번호는 숫자 4자리로 입력해주세요.', 'error');
      return;
    }
    const updatedConfig = {
      ...adminConfig,
      adminPin: cleaned,
      pin: cleaned
    };
    await saveAdminSettings(updatedConfig);
    setNewAdminPin('');
    showToast(`관리자 비밀번호가 (${cleaned})로 변경되었습니다!`, 'success');
  };

  const renderStatusBadge = (status) => {
    if (status === 'completed') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emerald-100 text-emerald-800 border border-emerald-200">
          <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
          제출 완료
        </span>
      );
    }
    if (status === 'partial') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-800 border border-amber-200">
          <span className="w-2 h-2 rounded-full bg-amber-500"></span>
          일부 제출
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-600 border border-slate-200">
        <span className="w-2 h-2 rounded-full bg-slate-400"></span>
        제출 대기중
      </span>
    );
  };

  // ==========================================
  // 5. 화면 렌더링
  // ==========================================
  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 font-sans pb-16">
      <input
        type="file"
        accept="image/*"
        ref={overwriteInputRef}
        onChange={handleOverwriteFileChange}
        className="hidden"
      />

      {activeAlarmBanner && (
        <div className="bg-indigo-600 text-white px-4 py-3 shadow-lg sticky top-0 z-50 flex items-center justify-between animate-bounce">
          <div className="flex items-center gap-3">
            <Bell className="w-6 h-6 text-amber-300 shrink-0" />
            <div>
              <p className="font-bold text-sm">{activeAlarmBanner.title}</p>
              <p className="text-xs text-indigo-100">{activeAlarmBanner.message}</p>
            </div>
          </div>
          <button
            onClick={() => setActiveAlarmBanner(null)}
            className="p-1.5 bg-indigo-500 hover:bg-indigo-400 rounded-lg text-xs font-semibold"
          >
            확인
          </button>
        </div>
      )}

      {toast && (
        <div className="fixed bottom-5 right-5 z-50 bg-slate-900 text-white px-4 py-3 rounded-xl shadow-xl flex items-center gap-2.5 text-sm transition-all">
          <Sparkles className="w-4 h-4 text-amber-400 shrink-0" />
          <span>{toast.msg}</span>
        </div>
      )}

      <header className="bg-white border-b border-slate-200 sticky top-0 z-30">
        <div className="max-w-5xl mx-auto px-4 h-16 flex items-center justify-between">
          <div
            onClick={() => { setViewMode('home'); setSelectedStudent(null); }}
            className="flex items-center gap-2.5 cursor-pointer group"
          >
            <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center font-bold shadow-sm group-hover:bg-indigo-700 transition">
              HW
            </div>
            <div>
              <h1 className="font-bold text-lg text-slate-900 leading-tight">스마트 숙제 체크</h1>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {viewMode !== 'home' && (
              <button
                onClick={() => { setViewMode('home'); setSelectedStudent(null); }}
                className="px-3 py-2 text-sm font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg flex items-center gap-1 transition"
              >
                <ChevronLeft className="w-4 h-4" />
                학생 선택으로
              </button>
            )}
            <button
              onClick={() => {
                setPinInput('');
                setPinError('');
                setPinModal({ open: true, type: 'admin', target: null });
              }}
              className={`px-3.5 py-2 rounded-xl text-sm font-semibold flex items-center gap-1.5 transition ${
                viewMode === 'admin'
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <ShieldCheck className="w-4 h-4" />
              관리자
            </button>
          </div>
        </div>
      </header>

      {/* VIEW 1: 메인 홈 */}
      {viewMode === 'home' && (
        <main className="max-w-3xl mx-auto px-4 pt-6">
          <div className="bg-white rounded-2xl p-3.5 shadow-sm border border-slate-200 mb-5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="p-2 bg-indigo-50 text-indigo-600 rounded-xl">
                <Calendar className="w-5 h-5" />
              </div>
              <div>
                <h2 className="font-bold text-slate-800 text-sm">제출 현황 조회 기준일</h2>
                <p className="text-xs text-slate-500">날짜를 변경해 학생별 제출 상태를 확인하세요</p>
              </div>
            </div>

            <select
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="bg-slate-50 border border-slate-300 text-slate-800 text-sm font-semibold rounded-xl px-3.5 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              {TRACKER_DATES.map((d) => (
                <option key={d} value={d}>
                  {d.replace('-', '월 ')}일
                </option>
              ))}
            </select>
          </div>

          <div className="mb-3 flex items-center justify-between">
            <h3 className="font-bold text-slate-800 text-base">학생 선택</h3>
            <span className="text-xs text-slate-500 flex items-center gap-1">
              <Clock className="w-3.5 h-3.5" /> 사진 5일 보관 후 자동 폐기
            </span>
          </div>

          {/* 네 명 이름 탭: 한 화면에 들어오는 2x2 둥근 정사각형 카드 */}
          <div className="grid grid-cols-2 gap-3.5 sm:gap-5 max-w-xl mx-auto">
            {STUDENTS.map((student) => {
              const status = getStudentDayStatus(student, selectedDate);
              const hasPin = Boolean(profiles[student]?.pin);
              const docId = `${student}_${selectedDate}`;
              const record = submissions[docId];
              const submittedSubs = SUBJECTS.filter(
                (s) => record?.subjects?.[s.id] && record.subjects[s.id].length > 0
              );

              return (
                <button
                  type="button"
                  key={student}
                  onClick={() => handleStudentClick(student)}
                  className="aspect-square bg-white rounded-3xl p-4 sm:p-5 border border-slate-200 shadow-sm hover:shadow-md hover:border-indigo-400 transition-all cursor-pointer group flex flex-col items-center justify-between text-center active:scale-95"
                >
                  <div className="w-full flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-slate-500 bg-slate-100 px-2 py-0.5 rounded-full">
                      {submittedSubs.length}/{SUBJECTS.length} 제출
                    </span>
                    {hasPin ? (
                      <span className="inline-flex items-center gap-0.5 text-[10px] px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 font-medium">
                        <Lock className="w-2.5 h-2.5" /> 잠금
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-0.5 text-[10px] px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-600 font-semibold">
                        <Unlock className="w-2.5 h-2.5" /> 미설정
                      </span>
                    )}
                  </div>

                  <div className="flex flex-col items-center gap-2 my-auto">
                    <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-gradient-to-br from-indigo-500 to-purple-600 text-white font-bold text-2xl flex items-center justify-center shadow-sm group-hover:scale-105 transition-transform">
                      {student[0]}
                    </div>
                    <h4 className="font-bold text-lg sm:text-xl text-slate-900">{student}</h4>
                  </div>

                  <div className="w-full flex flex-col items-center gap-1">
                    {renderStatusBadge(status)}
                  </div>
                </button>
              );
            })}
          </div>

          <div className="mt-6 bg-indigo-50/70 border border-indigo-100 rounded-2xl p-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="p-2.5 bg-indigo-600 text-white rounded-xl shrink-0">
                <Bell className="w-5 h-5" />
              </div>
              <div>
                <p className="text-sm font-bold text-slate-800">
                  {(() => {
                    const activeTimes = [];
                    if (adminConfig.regularAlarm?.enabled && adminConfig.regularAlarm?.time) {
                      activeTimes.push(`1차 ${adminConfig.regularAlarm.time}`);
                    }
                    if (adminConfig.regularAlarm?.enabled2 && adminConfig.regularAlarm?.time2) {
                      activeTimes.push(`2차 ${adminConfig.regularAlarm.time2}`);
                    }
                    return activeTimes.length > 0
                      ? `정기 숙제 알람 활성화 (매일 ${activeTimes.join(' / ')})`
                      : '정기 숙제 알람 비활성화';
                  })()}
                </p>
                <p className="text-xs text-slate-600 mt-0.5">
                  학생 방에서 개인 맞춤 알람 시간도 추가로 설정할 수 있습니다.
                </p>
              </div>
            </div>
            <button
              onClick={() => setActiveAlarmBanner({
                title: '🔔 테스트 알람',
                message: `${selectedStudent || '학생'}님, 숙제 제출 알람이 정상 작동 중입니다!`
              })}
              className="px-3 py-1.5 bg-white border border-indigo-200 text-indigo-700 rounded-xl text-xs font-semibold hover:bg-indigo-50 shrink-0"
            >
              알람 테스트
            </button>
          </div>
        </main>
      )}

      {/* VIEW 2: 학생 개인 숙제 제출 페이지 */}
      {viewMode === 'student' && selectedStudent && (
        <main className="max-w-4xl mx-auto px-4 pt-6">
          <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm mb-6">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-100">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-indigo-600 text-white font-bold text-xl flex items-center justify-center">
                  {selectedStudent[0]}
                </div>
                <div>
                  <div className="flex items-center gap-2.5">
                    <h2 className="text-xl font-bold text-slate-900">{selectedStudent} 학생 숙제방</h2>
                    {renderStatusBadge(getStudentDayStatus(selectedStudent, selectedDate))}
                  </div>
                  <p className="text-xs text-slate-500 mt-1">
                    시간 제한 없이 날짜를 선택해 사진을 올릴 수 있습니다. (업로드 시각 자동 기록)
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 bg-slate-50 p-2 rounded-xl border border-slate-200">
                <Calendar className="w-4 h-4 text-indigo-600 ml-1" />
                <span className="text-xs font-semibold text-slate-600">제출 날짜 선택:</span>
                <select
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  className="bg-white border border-slate-300 text-slate-800 text-sm font-bold rounded-lg px-3 py-1.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  {TRACKER_DATES.map((d) => (
                    <option key={d} value={d}>
                      {d.replace('-', '월 ')}일
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="pt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-sm">
                <Bell className="w-4 h-4 text-amber-500" />
                <span className="font-semibold text-slate-700">내 맞춤 숙제 알람 설정:</span>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="time"