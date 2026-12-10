import React, { useState, useEffect, useRef } from 'react';
import { initializeApp } from 'firebase/app';
import { getAuth, signInAnonymously, signInWithCustomToken, onAuthStateChanged } from 'firebase/auth';
import { getFirestore, doc, setDoc, collection, onSnapshot, updateDoc } from 'firebase/firestore';
import {
  BookOpen, Headphones, PenTool, FileText, Camera, Trash2, RefreshCw,
  Lock, Unlock, Calendar, Clock, Bell, Settings, ShieldCheck,
  ChevronLeft, X, Image as ImageIcon, Sparkles, UserCheck, Eye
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