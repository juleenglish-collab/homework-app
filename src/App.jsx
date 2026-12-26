import React, { useState, useEffect, useRef } from 'react';
import { initializeApp } from 'firebase/app';
import { getAuth, signInAnonymously, signInWithCustomToken, onAuthStateChanged } from 'firebase/auth';
import { getFirestore, doc, setDoc, collection, onSnapshot, updateDoc } from 'firebase/firestore';
import {
  BookOpen, Headphones, PenTool, FileText, Camera, Trash2, RefreshCw,
  Lock, Unlock, Calendar, Clock, Bell, Settings, ShieldCheck,
  ChevronLeft, X, Image as ImageIcon, Sparkles, UserCheck, Eye, Check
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

const getTodayTrackerDate = () => {
  const now = new Date();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const todayStr = `${mm}-${dd}`;
  if (TRACKER_DATES.includes(todayStr)) {
    return todayStr;
  }
  if (mm === '01' && now.getDate() > 3) {
    return TRACKER_DATES[TRACKER_DATES.length - 1];
  }
  return TRACKER_DATES[0];
};

// 이미지 압축 함수 (Firestore 과목별 1MB 문서 제한 대응)
const compressImage = (file) => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = (event) => {
      const img = new Image();
      img.src = event.target.result;
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const MAX_WIDTH = 640;
        const scaleSize = img.width > MAX_WIDTH ? MAX_WIDTH / img.width : 1;
        canvas.width = Math.round(img.width * scaleSize);
        canvas.height = Math.round(img.height * scaleSize);
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.5);
        resolve(dataUrl);
      };
      img.onerror = (err) => reject(err);
    };
    reader.onerror = (err) => reject(err);
  });
};

const estimateDocBytes = (obj) => {
  try {
    return new Blob([JSON.stringify(obj)]).size;
  } catch {
    return 0;
  }
};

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

// 7일 보관 만료 여부 및 남은 시간 계산
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

const getRetentionInfo = (uploadedAt) => {
  const elapsed = Date.now() - uploadedAt;
  const remaining = SEVEN_DAYS_MS - elapsed;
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
  const [isAdminConfigLoaded, setIsAdminConfigLoaded] = useState(false);
  const [adminConfigError, setAdminConfigError] = useState('');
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
      message: '오늘의 영어 숙제를 제출할 시간입니다!',
      message2: '오늘 숙제 제출 마감 전 한 번 더 확인해주세요!'
    }
  });

  const [viewMode, setViewMode] = useState('home');
  const [isAdminAuthenticated, setIsAdminAuthenticated] = useState(false);
  const [selectedStudent, setSelectedStudent] = useState(null);
  const [selectedDate, setSelectedDate] = useState(() => getTodayTrackerDate());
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
  const [isUploading, setIsUploading] = useState(false);

  const overwriteInputRef = useRef(null);
  const [overwriteTarget, setOverwriteTarget] = useState(null);
  const lastAutoDateRef = useRef(getTodayTrackerDate());

  const showToast = (msg, type = 'info') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 4000);
  };

  const handleSelectToday = () => {
    const todayDate = getTodayTrackerDate();
    lastAutoDateRef.current = todayDate;
    setSelectedDate(todayDate);
    showToast(`${todayDate.replace('-', '월 ')}일(오늘)로 이동했습니다.`, 'info');
  };

  useEffect(() => {
    const syncDate = () => {
      const currentToday = getTodayTrackerDate();
      if (currentToday !== lastAutoDateRef.current) {
        lastAutoDateRef.current = currentToday;
        setSelectedDate(currentToday);
      }
    };
    const timer = setInterval(syncDate, 60000);
    window.addEventListener('focus', syncDate);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', syncDate);
    };
  }, []);

  // 1. Firebase 익명 인증 초기화 (안정화 버전)
  useEffect(() => {
    let active = true;
    const ensureAuth = async () => {
      try {
        if (typeof __initial_auth_token !== 'undefined' && __initial_auth_token) {
          await signInWithCustomToken(auth, __initial_auth_token);
        } else if (!auth.currentUser) {
          await signInAnonymously(auth);
        }
      } catch (err) {
        console.error('Auth error:', err);
        if (active) setIsAdminConfigLoaded(true);
      }
    };
    ensureAuth();
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      if (!active) return;
      setUser(currentUser);
      if (!currentUser) {
        ensureAuth();
      }
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  // 2. Firestore 실시간 데이터 구독 (과목별 문서 + 기존 통합 문서 병합 호환)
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
        const merged = {};
        const now = Date.now();

        snap.forEach((docSnap) => {
          const docData = docSnap.data();
          const docId = docSnap.id;

          // 새 과목별 문서 구조: { student, date, subjectId, photos: [] }
          if (docData.subjectId && Array.isArray(docData.photos)) {
            const baseId = `${docData.student}_${docData.date}`;
            if (!merged[baseId]) {
              merged[baseId] = {
                student: docData.student,
                date: docData.date,
                subjects: {},
                checkedSubjects: {}
              };
            }
            const validPhotos = docData.photos.filter((p) => (now - p.uploadedAt) < SEVEN_DAYS_MS);
            if (validPhotos.length !== docData.photos.length) {
              updateDoc(doc(db, 'artifacts', appId, 'public', 'data', 'homework_submissions', docId), {
                photos: validPhotos
              }).catch((e) => console.error('Auto cleanup error:', e));
            }
            const existingList = merged[baseId].subjects[docData.subjectId] || [];
            merged[baseId].subjects[docData.subjectId] = [...existingList, ...validPhotos];
            if (typeof docData.checked === 'boolean') {
              merged[baseId].checkedSubjects[docData.subjectId] = docData.checked;
            }
            return;
          }

          // 기존 통합 문서 구조 호환: { student, date, subjects: { vocab: [...] } }
          let needsCleanup = false;
          const cleanedSubjects = { ...(docData.subjects || {}) };

          Object.keys(cleanedSubjects).forEach((subKey) => {
            const photos = cleanedSubjects[subKey] || [];
            const validPhotos = photos.filter((p) => (now - p.uploadedAt) < SEVEN_DAYS_MS);
            if (validPhotos.length !== photos.length) {
              cleanedSubjects[subKey] = validPhotos;
              needsCleanup = true;
            }
          });

          if (!merged[docId]) {
            merged[docId] = {
              student: docData.student,
              date: docData.date,
              subjects: {},
              checkedSubjects: {}
            };
          }

          Object.keys(cleanedSubjects).forEach((subKey) => {
            const existingList = merged[docId].subjects[subKey] || [];
            merged[docId].subjects[subKey] = [...cleanedSubjects[subKey], ...existingList];
          });

          merged[docId].checkedSubjects = {
            ...(docData.checkedSubjects || {}),
            ...(merged[docId].checkedSubjects || {})
          };

          if (needsCleanup) {
            updateDoc(doc(db, 'artifacts', appId, 'public', 'data', 'homework_submissions', docId), {
              subjects: cleanedSubjects
            }).catch((e) => console.error('Auto cleanup error:', e));
          }
        });

        setSubmissions(merged);
      },
      (err) => console.error('Submissions snapshot error:', err)
    );

    const unsubAdmin = onSnapshot(
      doc(db, 'artifacts', appId, 'public', 'data', 'admin_settings', 'config'),
      (docSnap) => {
        if (docSnap.exists()) {
          const docData = docSnap.data();
          const resolvedPin = String(docData.adminPin ?? docData.pin ?? '').trim();
          setAdminConfig((prev) => ({
            ...prev,
            ...docData,
            adminPin: resolvedPin || prev.adminPin,
            pin: resolvedPin || prev.pin,
            regularAlarm: {
              ...prev.regularAlarm,
              ...(docData.regularAlarm || {}),
              message2:
                docData.regularAlarm?.message2 ??
                prev.regularAlarm?.message2 ??
                '오늘 숙제 제출 마감 전 한 번 더 확인해주세요!'
            }
          }));
          setAdminConfigError('');
        } else {
          setAdminConfigError('not-found');
        }
        setIsAdminConfigLoaded(true);
      },
      (err) => {
        console.error('Admin config error:', err);
        setAdminConfigError(err?.code || 'permission-denied');
        setIsAdminConfigLoaded(true);
      }
    );

    return () => {
      unsubProfiles();
      unsubSubmissions();
      unsubAdmin();
    };
  }, [user]);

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
            ? '1차'
            : '2차';
          const alarmText = isFirstAlarmMatch
            ? (adminConfig.regularAlarm.message || '숙제를 제출할 시간입니다!')
            : (adminConfig.regularAlarm.message2 || adminConfig.regularAlarm.message || '숙제를 제출할 시간입니다!');
          setActiveAlarmBanner({
            title: `${orderLabel} 숙제 제출 알람 (${currentHHMM})`,
            message: alarmText
          });
        }
        if (selectedStudent && profiles[selectedStudent]?.personalAlarm?.enabled) {
          if (profiles[selectedStudent].personalAlarm.time === currentHHMM) {
            setActiveAlarmBanner({
              title: `${selectedStudent} 학생 맞춤 알람`,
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

  const isSubjectCheckedByTeacher = (studentName, dateStr, subjectId) => {
    const baseId = `${studentName}_${dateStr}`;
    return Boolean(submissions[baseId]?.checkedSubjects?.[subjectId]);
  };

  const handleToggleTeacherCheck = async (studentName, dateStr, subjectId) => {
    if (!user) return;
    const baseId = `${studentName}_${dateStr}`;
    const subjectDocId = `${baseId}_${subjectId}`;
    const nextChecked = !isSubjectCheckedByTeacher(studentName, dateStr, subjectId);

    try {
      await setDoc(
        doc(db, 'artifacts', appId, 'public', 'data', 'homework_submissions', subjectDocId),
        {
          student: studentName,
          date: dateStr,
          subjectId,
          checked: nextChecked,
          lastUpdated: Date.now()
        },
        { merge: true }
      );
      showToast(
        nextChecked
          ? `${studentName} 학생의 과목 확인이 완료되었습니다.`
          : `${studentName} 학생의 과목 확인이 해제되었습니다.`,
        'success'
      );
    } catch (err) {
      console.error(err);
      showToast(`확인 상태 저장 오류 (${err?.code || 'error'})`, 'error');
    }
  };

  const getStudentDayStatus = (studentName, dateStr) => {
    const baseId = `${studentName}_${dateStr}`;
    const record = submissions[baseId];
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
    if (isAdminAuthenticated) {
      setSelectedStudent(studentName);
      setViewMode('student');
      return;
    }

    const profile = profiles[studentName];
    setPinInput('');
    setPinError('');
    if (!profile || !profile.pin) {
      setPinModal({ open: true, type: 'create', target: studentName });
    } else {
      setPinModal({ open: true, type: 'verify', target: studentName });
    }
  };

  const handleAdminButtonClick = () => {
    if (isAdminAuthenticated) {
      setSelectedStudent(null);
      setViewMode('admin');
      return;
    }
    setPinInput('');
    setPinError('');
    setPinModal({ open: true, type: 'admin', target: null });
  };

  const handlePinSubmit = async (e) => {
    e.preventDefault();
    const cleanedPin = pinInput.trim();
    if (cleanedPin.length !== 4 || !/^\d{4}$/.test(cleanedPin)) {
      setPinError('숫자 4자리를 정확히 입력해주세요.');
      return;
    }

    if (pinModal.type === 'create') {
      try {
        await setDoc(doc(db, 'artifacts', appId, 'public', 'data', 'student_profiles', pinModal.target), {
          name: pinModal.target,
          pin: cleanedPin,
          personalAlarm: profiles[pinModal.target]?.personalAlarm || { enabled: false, time: '21:00' }
        }, { merge: true });
        setSelectedStudent(pinModal.target);
        setViewMode('student');
        setPinModal({ open: false, type: '', target: null });
        showToast(`${pinModal.target} 학생의 4자리 비밀번호가 설정되었습니다!`, 'success');
      } catch (err) {
        setPinError(`저장 중 오류가 발생했습니다. (${err?.code || 'error'})`);
      }
    } else if (pinModal.type === 'verify') {
      const savedPin = String(profiles[pinModal.target]?.pin || '').trim();
      if (cleanedPin === savedPin) {
        setSelectedStudent(pinModal.target);
        setViewMode('student');
        setPinModal({ open: false, type: '', target: null });
      } else {
        setPinError('비밀번호가 일치하지 않습니다.');
      }
    } else if (pinModal.type === 'admin') {
      if (!isAdminConfigLoaded) {
        setPinError('관리자 설정을 불러오는 중입니다. 1~2초 후 다시 시도해주세요.');
        return;
      }
      if (adminConfigError && adminConfigError !== 'not-found') {
        setPinError(`관리자 설정을 불러오지 못했습니다. (${adminConfigError})`);
        return;
      }
      const expectedAdminPin = String(adminConfig?.adminPin ?? adminConfig?.pin ?? '0000').trim();
      if (cleanedPin === expectedAdminPin) {
        setIsAdminAuthenticated(true);
        setViewMode('admin');
        setPinModal({ open: false, type: '', target: null });
        showToast('관리자 인증 완료! 이제 학생 방에도 자유롭게 입장할 수 있습니다.', 'success');
      } else {
        setPinError('관리자 비밀번호가 일치하지 않습니다.');
      }
    }
  };

  // 과목별 문서(학생_날짜_과목)에 사진 저장
  const handlePhotoUpload = async (e, subjectId) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0 || !selectedStudent || !user || isUploading) return;

    setIsUploading(true);
    showToast(`${files.length}장의 사진을 압축하여 업로드하는 중입니다...`, 'info');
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

      const baseId = `${selectedStudent}_${selectedDate}`;
      const subjectDocId = `${baseId}_${subjectId}`;
      const existingPhotos = submissions[baseId]?.subjects?.[subjectId] || [];

      const payload = {
        student: selectedStudent,
        date: selectedDate,
        subjectId,
        photos: [...existingPhotos, ...newPhotos],
        lastUpdated: Date.now()
      };

      if (estimateDocBytes(payload) > 950000) {
        showToast('이 과목의 오늘 사진 용량이 1MB 한도에 가까워졌습니다. 일부 삭제 후 올려주세요.', 'error');
        return;
      }

      await setDoc(
        doc(db, 'artifacts', appId, 'public', 'data', 'homework_submissions', subjectDocId),
        payload,
        { merge: true }
      );

      showToast(`${files.length}장의 사진이 제출되었습니다!`, 'success');
    } catch (err) {
      console.error('Upload error:', err);
      const code = err?.code || err?.name || 'unknown';
      const msg = String(err?.message || '');
      if (msg.includes('maximum size') || msg.includes('exceeds') || code === 'invalid-argument') {
        showToast('해당 과목 용량(1MB)이 가득 찼습니다. 기존 사진을 일부 삭제 후 시도해주세요.', 'error');
      } else {
        showToast(`사진 업로드 실패 (${code})`, 'error');
      }
    } finally {
      setIsUploading(false);
      e.target.value = '';
    }
  };

  const handleDeletePhoto = async (subjectId, photoIndex) => {
    if (!selectedStudent || !user) return;
    const baseId = `${selectedStudent}_${selectedDate}`;
    const subjectDocId = `${baseId}_${subjectId}`;
    const currentList = [...(submissions[baseId]?.subjects?.[subjectId] || [])];
    if (photoIndex < 0 || photoIndex >= currentList.length) return;

    currentList.splice(photoIndex, 1);

    try {
      await setDoc(
        doc(db, 'artifacts', appId, 'public', 'data', 'homework_submissions', subjectDocId),
        {
          student: selectedStudent,
          date: selectedDate,
          subjectId,
          photos: currentList,
          lastUpdated: Date.now()
        },
        { merge: true }
      );
      showToast('사진이 삭제되었습니다.', 'info');
    } catch (err) {
      showToast(`삭제 오류 (${err?.code || 'error'})`, 'error');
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
    if (!file || !overwriteTarget || !selectedStudent || isUploading) return;

    setIsUploading(true);
    try {
      const compressedDataUrl = await compressImage(file);
      const baseId = `${selectedStudent}_${selectedDate}`;
      const subjectDocId = `${baseId}_${overwriteTarget.subjectId}`;
      const updatedList = [...(submissions[baseId]?.subjects?.[overwriteTarget.subjectId] || [])];

      updatedList[overwriteTarget.photoIndex] = {
        id: `${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
        url: compressedDataUrl,
        uploadedAt: Date.now(),
        fileName: file.name
      };

      const payload = {
        student: selectedStudent,
        date: selectedDate,
        subjectId: overwriteTarget.subjectId,
        photos: updatedList,
        lastUpdated: Date.now()
      };

      if (estimateDocBytes(payload) > 950000) {
        showToast('과목 용량(1MB) 초과로 덮어쓰기가 취소되었습니다.', 'error');
        return;
      }

      await setDoc(
        doc(db, 'artifacts', appId, 'public', 'data', 'homework_submissions', subjectDocId),
        payload,
        { merge: true }
      );

      showToast('사진이 새로운 이미지로 덮어씌워졌습니다!', 'success');
    } catch (err) {
      showToast(`덮어쓰기 오류 (${err?.code || 'error'})`, 'error');
    } finally {
      setIsUploading(false);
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
      const normalizedPin = String(newConfig.adminPin ?? newConfig.pin ?? '0000').trim();
      const normalizedConfig = {
        ...newConfig,
        adminPin: normalizedPin,
        pin: normalizedPin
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
        <span className="inline-flex items-center px-3.5 py-1 rounded-full text-xs font-bold bg-emerald-600 text-white shadow-2xs">
          제출 완료
        </span>
      );
    }
    if (status === 'partial') {
      return (
        <span className="inline-flex items-center px-3.5 py-1 rounded-full text-xs font-bold bg-amber-400 text-slate-900 shadow-2xs">
          일부 제출
        </span>
      );
    }
    return (
      <span className="inline-flex items-center px-3.5 py-1 rounded-full text-xs font-bold bg-slate-600 text-white">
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
        <div className="max-w-5xl mx-auto px-4 h-16 flex items-center justify-between gap-2">
          <div
            onClick={() => { setViewMode('home'); setSelectedStudent(null); }}
            className="flex items-center gap-2.5 cursor-pointer group"
          >
            <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center font-bold shadow-sm group-hover:bg-indigo-700 transition">
              HW
            </div>
            <div>
              <h1 className="font-bold text-lg text-slate-900 leading-tight">숙제 체크</h1>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {isAdminAuthenticated && (
              <div className="hidden sm:flex items-center gap-1.5 bg-emerald-50 border border-emerald-200 text-emerald-700 px-2.5 py-1 rounded-xl text-xs font-bold">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>관리자 모드</span>
                <button
                  type="button"
                  onClick={() => {
                    setIsAdminAuthenticated(false);
                    if (viewMode === 'admin') {
                      setViewMode('home');
                    }
                    showToast('관리자 인증이 해제되었습니다.', 'info');
                  }}
                  className="ml-1 text-[11px] underline text-emerald-800 hover:text-rose-600 cursor-pointer"
                >
                  해제
                </button>
              </div>
            )}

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
              onClick={handleAdminButtonClick}
              className={`px-3.5 py-2 rounded-xl text-sm font-semibold flex items-center gap-1.5 transition cursor-pointer ${
                viewMode === 'admin'
                  ? 'bg-slate-900 text-white'
                  : isAdminAuthenticated
                  ? 'bg-indigo-600 text-white hover:bg-indigo-700'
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
                <h2 className="font-bold text-slate-800 text-sm">제출 현황 조회</h2>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleSelectToday}
                className="px-3 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold transition cursor-pointer"
              >
                오늘
              </button>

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
          </div>

          <div className="mb-3.5 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <h3 className="font-bold text-slate-800 text-base">학생 선택</h3>
              {isAdminAuthenticated && (
                <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-700">
                  관리자 바로 입장 가능
                </span>
              )}
            </div>
            <span className="text-xs text-slate-500 flex items-center gap-1">
              <Clock className="w-3.5 h-3.5" /> 사진 7일 보관 후 자동 폐기
            </span>
          </div>

          <div className="grid grid-cols-2 gap-4 sm:gap-5 max-w-md mx-auto">
            {STUDENTS.map((student) => {
              const status = getStudentDayStatus(student, selectedDate);
              const hasPin = Boolean(profiles[student]?.pin);

              const cardStyle =
                status === 'completed'
                  ? 'bg-emerald-50/70 border-emerald-200 hover:border-emerald-400'
                  : status === 'partial'
                  ? 'bg-amber-50/70 border-amber-200 hover:border-amber-400'
                  : 'bg-slate-100/80 border-slate-200 hover:border-slate-400';

              return (
                <button
                  type="button"
                  key={student}
                  onClick={() => handleStudentClick(student)}
                  className={`aspect-square rounded-3xl p-4 sm:p-5 border-2 shadow-2xs hover:shadow-md transition-all cursor-pointer flex flex-col items-center justify-between text-center active:scale-95 ${cardStyle}`}
                >
                  <div className="w-full flex justify-end">
                    {isAdminAuthenticated ? (
                      <span className="inline-flex items-center gap-1 text-[11px] text-indigo-600 font-bold">
                        <Unlock className="w-3 h-3" /> 바로 입장
                      </span>
                    ) : hasPin ? (
                      <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 font-medium">
                        <Lock className="w-3 h-3" /> 잠금됨
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[11px] text-indigo-600 font-semibold">
                        <Unlock className="w-3 h-3" /> 미설정
                      </span>
                    )}
                  </div>

                  <h4 className="font-extrabold text-2xl sm:text-3xl text-slate-900 tracking-tight my-auto">
                    {student}
                  </h4>

                  <div className="pb-1">
                    {renderStatusBadge(status)}
                  </div>
                </button>
              );
            })}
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
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <h2 className="text-xl font-bold text-slate-900">{selectedStudent} 학생 숙제방</h2>
                    {renderStatusBadge(getStudentDayStatus(selectedStudent, selectedDate))}
                    {isAdminAuthenticated && (
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-indigo-100 text-indigo-700">
                        관리자 열람 중
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 mt-1">
                    시간 제한 없이 날짜를 선택해 사진을 올릴 수 있습니다. (과목별 분리 저장 · 7일 자동 보관)
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 bg-slate-50 p-2 rounded-xl border border-slate-200 flex-wrap">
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
                <button
                  type="button"
                  onClick={handleSelectToday}
                  className="px-3 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold transition cursor-pointer"
                >
                  오늘
                </button>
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
                  value={profiles[selectedStudent]?.personalAlarm?.time || '21:00'}
                  onChange={(e) =>
                    savePersonalAlarm(
                      profiles[selectedStudent]?.personalAlarm?.enabled ?? true,
                      e.target.value
                    )
                  }
                  className="border border-slate-300 rounded-lg px-2.5 py-1 text-sm font-medium text-slate-700"
                />
                <button
                  onClick={() =>
                    savePersonalAlarm(
                      !(profiles[selectedStudent]?.personalAlarm?.enabled),
                      profiles[selectedStudent]?.personalAlarm?.time || '21:00'
                    )
                  }
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                    profiles[selectedStudent]?.personalAlarm?.enabled
                      ? 'bg-amber-500 text-white'
                      : 'bg-slate-200 text-slate-600'
                  }`}
                >
                  {profiles[selectedStudent]?.personalAlarm?.enabled ? '알람 켜짐' : '알람 꺼짐'}
                </button>
                <button
                  onClick={() => {
                    setPinInput('');
                    setPinError('');
                    setPinModal({ open: true, type: 'create', target: selectedStudent });
                  }}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700"
                >
                  비밀번호 변경
                </button>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-4 gap-2 mb-6">
            {SUBJECTS.map((sub) => {
              const Icon = sub.icon;
              const isSelected = activeSubject === sub.id;
              const isRequired = isSubjectRequiredOnDate(selectedStudent, sub.id, selectedDate);
              const isChecked = isSubjectCheckedByTeacher(selectedStudent, selectedDate, sub.id);

              return (
                <button
                  key={sub.id}
                  onClick={() => setActiveSubject(sub.id)}
                  className={`p-3.5 rounded-2xl border text-left transition-all relative flex flex-col items-center sm:items-start gap-1.5 ${
                    isSelected
                      ? 'bg-white border-indigo-600 ring-2 ring-indigo-600/20 shadow-sm'
                      : 'bg-white/70 border-slate-200 hover:bg-white'
                  }`}
                >
                  <div className={`p-2 rounded-xl ${sub.bg} ${sub.color}`}>
                    <Icon className="w-5 h-5" />
                  </div>
                  <div className="mt-1">
                    <p className="font-bold text-sm text-slate-900 flex items-center gap-1">
                      <span>{sub.name}</span>
                      {isChecked && <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {isRequired ? '오늘 필수 제출' : '선택/격일 과목'}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>

          {(() => {
            const currentSub = SUBJECTS.find((s) => s.id === activeSubject);
            const baseId = `${selectedStudent}_${selectedDate}`;
            const photos = submissions[baseId]?.subjects?.[activeSubject] || [];
            const isRequired = isSubjectRequiredOnDate(selectedStudent, activeSubject, selectedDate);
            const currentFreq = getSubjectFrequency(selectedStudent, activeSubject);
            const isChecked = isSubjectCheckedByTeacher(selectedStudent, selectedDate, activeSubject);

            return (
              <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-100">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-lg font-bold text-slate-900">
                        [{selectedDate.replace('-', '/')}] {currentSub.name} 숙제 제출
                      </h3>
                      <span
                        className={`text-xs px-2.5 py-0.5 rounded-full font-semibold ${
                          isRequired
                            ? 'bg-indigo-100 text-indigo-700'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {currentFreq === 'every2days' ? '이틀에 한 번 제출' : '매일 제출'}
                      </span>
                      {isChecked && (
                        <span className="inline-flex items-center gap-1 text-xs px-2.5 py-0.5 rounded-full font-bold bg-emerald-100 text-emerald-700">
                          <Check className="w-3.5 h-3.5" /> 선생님 확인 완료
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 mt-1">
                      카메라로 직접 촬영하거나 앨범에서 여러 장을 한 번에 선택할 수 있습니다.
                    </p>
                  </div>

                  <label className={`cursor-pointer bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-sm px-5 py-3 rounded-xl shadow-sm flex items-center justify-center gap-2 transition active:scale-95 ${isUploading ? 'opacity-60 pointer-events-none' : ''}`}>
                    <Camera className="w-5 h-5" />
                    <span>{isUploading ? '업로드 중...' : '사진 찍기 / 여러 장 올리기'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      disabled={isUploading}
                      onChange={(e) => handlePhotoUpload(e, activeSubject)}
                      className="hidden"
                    />
                  </label>
                </div>

                {photos.length === 0 ? (
                  <div className="py-14 text-center border-2 border-dashed border-slate-200 rounded-2xl mt-5 bg-slate-50/50">
                    <ImageIcon className="w-12 h-12 text-slate-300 mx-auto mb-3" />
                    <p className="text-sm font-semibold text-slate-600">아직 제출된 {currentSub.name} 숙제 사진이 없습니다.</p>
                    <p className="text-xs text-slate-400 mt-1">위 버튼을 눌러 숙제 사진을 업로드해주세요.</p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-5">
                    {photos.map((photo, idx) => {
                      const retention = getRetentionInfo(photo.uploadedAt);
                      return (
                        <div
                          key={photo.id || idx}
                          className="border border-slate-200 rounded-2xl overflow-hidden bg-slate-50 flex flex-col"
                        >
                          <div
                            onClick={() => setPreviewImage(photo)}
                            className="relative h-56 bg-slate-900 cursor-zoom-in group overflow-hidden"
                          >
                            <img
                              src={photo.url}
                              alt={`${currentSub.name} 숙제 ${idx + 1}`}
                              className="w-full h-full object-contain group-hover:scale-105 transition-transform"
                            />
                            <div className="absolute top-2.5 left-2.5 bg-black/70 text-white text-xs font-bold px-2.5 py-1 rounded-lg">
                              #{idx + 1}
                            </div>
                            <div className="absolute bottom-2.5 right-2.5 bg-black/70 text-white text-[11px] px-2 py-1 rounded-lg flex items-center gap-1">
                              <Eye className="w-3 h-3" /> 크게 보기
                            </div>
                          </div>

                          <div className="p-3.5 bg-white flex-1 flex flex-col justify-between gap-3">
                            <div>
                              <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                                <Clock className="w-3.5 h-3.5 text-indigo-600" />
                                <span>업로드: {formatExactTime(photo.uploadedAt)}</span>
                              </div>
                              <p className="text-[11px] text-rose-500 font-medium mt-1">
                                {retention.text} (7일 보관 정책)
                              </p>
                            </div>

                            <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
                              <button
                                disabled={isUploading}
                                onClick={() => triggerOverwrite(activeSubject, idx)}
                                className="flex-1 py-2 px-3 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition disabled:opacity-50"
                              >
                                <RefreshCw className="w-3.5 h-3.5" />
                                덮어씌우기
                              </button>
                              <button
                                disabled={isUploading}
                                onClick={() => handleDeletePhoto(activeSubject, idx)}
                                className="py-2 px-3 bg-rose-50 hover:bg-rose-100 text-rose-600 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition disabled:opacity-50"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                삭제
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })()}
        </main>
      )}

      {/* VIEW 3: 관리자 페이지 */}
      {viewMode === 'admin' && (
        <main className="max-w-5xl mx-auto px-4 pt-6 space-y-6">
          <section className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
              <div>
                <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                  <UserCheck className="w-5 h-5 text-indigo-600" />
                  학생별 숙제 제출 현황 (12/10 ~ 1/3)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  날짜 칸을 클릭하면 해당 학생이 제출한 사진과 정확한 업로드 시각을 확인할 수 있습니다.
                </p>
              </div>

              <div className="flex items-center gap-3 text-xs font-semibold flex-wrap">
                <span className="flex items-center gap-1.5">
                  <span className="w-3.5 h-3.5 rounded bg-emerald-500 inline-block"></span> 완료
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-3.5 h-3.5 rounded bg-amber-400 inline-block"></span> 일부
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-3.5 h-3.5 rounded bg-slate-200 inline-block"></span> 대기
                </span>
              </div>
            </div>

            <div className="overflow-x-auto pb-2">
              <table className="w-full border-collapse text-center">
                <thead>
                  <tr>
                    <th className="sticky left-0 z-10 bg-slate-100 text-slate-700 font-bold text-xs py-3 px-4 rounded-tl-xl border-b border-slate-200 min-w-[80px]">
                      학생 이름
                    </th>
                    {TRACKER_DATES.map((d) => (
                      <th
                        key={d}
                        className="bg-slate-50 text-slate-600 font-semibold text-[11px] py-2.5 px-2 border-b border-slate-200 min-w-[46px]"
                      >
                        {d.replace('-', '/')}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {STUDENTS.map((student) => (
                    <tr key={student} className="border-b border-slate-100 hover:bg-slate-50/60">
                      <td className="sticky left-0 z-10 bg-white font-bold text-sm text-slate-800 py-3 px-4 border-r border-slate-100">
                        {student}
                      </td>
                      {TRACKER_DATES.map((d) => {
                        const status = getStudentDayStatus(student, d);
                        let cellBg = 'bg-slate-100 hover:bg-slate-200 text-slate-400';
                        let label = '-';
                        if (status === 'completed') {
                          cellBg = 'bg-emerald-500 hover:bg-emerald-600 text-white shadow-sm';
                          label = '완료';
                        } else if (status === 'partial') {
                          cellBg = 'bg-amber-400 hover:bg-amber-500 text-white shadow-sm';
                          label = '일부';
                        }

                        return (
                          <td key={d} className="p-1.5">
                            <button
                              onClick={() => setAdminDetailCell({ student, date: d })}
                              title={`${student} - ${d.replace('-', '/')} 상세 보기`}
                              className={`w-9 h-9 rounded-lg text-[10px] font-bold transition-transform hover:scale-110 flex items-center justify-center mx-auto ${cellBg}`}
                            >
                              {label}
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <section className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2 mb-1">
                <Settings className="w-5 h-5 text-indigo-600" />
                학생별 영역별 숙제 제출 주기 설정
              </h3>
              <p className="text-xs text-slate-500 mb-4">
                학생을 선택한 뒤, 네 가지 영역마다 매일 또는 이틀에 한 번 제출 주기를 개별 지정하세요.
              </p>

              <div className="grid grid-cols-4 gap-1.5 bg-slate-100 p-1.5 rounded-xl mb-4">
                {STUDENTS.map((st) => (
                  <button
                    key={st}
                    onClick={() => setAdminFreqStudent(st)}
                    className={`py-2 rounded-lg text-xs font-bold transition ${
                      adminFreqStudent === st
                        ? 'bg-white text-indigo-600 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>

              <div className="space-y-3">
                {SUBJECTS.map((sub) => {
                  const currentFreq = getSubjectFrequency(adminFreqStudent, sub.id);
                  const updateStudentFreq = (freqValue) => {
                    const prevStudentMap = adminConfig.studentSubjectFrequency?.[adminFreqStudent] || {};
                    saveAdminSettings({
                      ...adminConfig,
                      studentSubjectFrequency: {
                        ...(adminConfig.studentSubjectFrequency || {}),
                        [adminFreqStudent]: {
                          ...prevStudentMap,
                          [sub.id]: freqValue
                        }
                      }
                    });
                  };

                  return (
                    <div
                      key={sub.id}
                      className="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-slate-200"
                    >
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded-md">
                          {adminFreqStudent}
                        </span>
                        <span className="font-bold text-sm text-slate-800">{sub.name}</span>
                      </div>
                      <div className="flex items-center gap-1.5 bg-white p-1 rounded-lg border border-slate-200">
                        <button
                          onClick={() => updateStudentFreq('daily')}
                          className={`px-3 py-1 rounded-md text-xs font-bold transition ${
                            currentFreq === 'daily'
                              ? 'bg-indigo-600 text-white'
                              : 'text-slate-600 hover:bg-slate-100'
                          }`}
                        >
                          매일 제출
                        </button>
                        <button
                          onClick={() => updateStudentFreq('every2days')}
                          className={`px-3 py-1 rounded-md text-xs font-bold transition ${
                            currentFreq === 'every2days'
                              ? 'bg-indigo-600 text-white'
                              : 'text-slate-600 hover:bg-slate-100'
                          }`}
                        >
                          이틀에 한 번
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            <section className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm flex flex-col justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900 flex items-center gap-2 mb-1">
                  <Bell className="w-5 h-5 text-amber-500" />
                  숙제 알람 발송 설정 (최대 2회)
                </h3>
                <p className="text-xs text-slate-500 mb-4">
                  지정된 두 가지 시각과 문구에 맞춰 모든 학생 화면에 숙제 제출 독려 알람을 발송합니다.
                </p>

                <div className="space-y-3 bg-slate-50 p-4 rounded-xl border border-slate-200">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-700">1차 발송 시각</span>
                    <div className="flex items-center gap-2">
                      <input
                        type="time"
                        value={adminConfig.regularAlarm?.time || '18:00'}
                        onChange={(e) =>
                          saveAdminSettings({
                            ...adminConfig,
                            regularAlarm: { ...adminConfig.regularAlarm, time: e.target.value }
                          })
                        }
                        className="border border-slate-300 bg-white rounded-lg px-2.5 py-1 text-sm font-bold text-slate-800"
                      />
                      <button
                        onClick={() =>
                          saveAdminSettings({
                            ...adminConfig,
                            regularAlarm: {
                              ...adminConfig.regularAlarm,
                              enabled: !adminConfig.regularAlarm?.enabled
                            }
                          })
                        }
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                          adminConfig.regularAlarm?.enabled
                            ? 'bg-emerald-600 text-white'
                            : 'bg-slate-300 text-slate-700'
                        }`}
                      >
                        {adminConfig.regularAlarm?.enabled ? 'ON' : 'OFF'}
                      </button>
                    </div>
                  </div>

                  <div className="pb-2.5 border-b border-slate-200/80">
                    <label className="block text-xs font-semibold text-slate-600 mb-1">1차 알람 문구</label>
                    <input
                      type="text"
                      value={adminConfig.regularAlarm?.message || ''}
                      onChange={(e) =>
                        setAdminConfig({
                          ...adminConfig,
                          regularAlarm: { ...adminConfig.regularAlarm, message: e.target.value }
                        })
                      }
                      onBlur={() => saveAdminSettings(adminConfig)}
                      placeholder="예: 오늘의 영어 숙제를 제출할 시간입니다!"
                      className="w-full border border-slate-300 bg-white rounded-lg px-3 py-2 text-xs text-slate-800"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-700">2차 발송 시각</span>
                    <div className="flex items-center gap-2">
                      <input
                        type="time"
                        value={adminConfig.regularAlarm?.time2 || '21:00'}
                        onChange={(e) =>
                          saveAdminSettings({
                            ...adminConfig,
                            regularAlarm: { ...adminConfig.regularAlarm, time2: e.target.value }
                          })
                        }
                        className="border border-slate-300 bg-white rounded-lg px-2.5 py-1 text-sm font-bold text-slate-800"
                      />
                      <button
                        onClick={() =>
                          saveAdminSettings({
                            ...adminConfig,
                            regularAlarm: {
                              ...adminConfig.regularAlarm,
                              enabled2: !adminConfig.regularAlarm?.enabled2
                            }
                          })
                        }
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                          adminConfig.regularAlarm?.enabled2
                            ? 'bg-emerald-600 text-white'
                            : 'bg-slate-300 text-slate-700'
                        }`}
                      >
                        {adminConfig.regularAlarm?.enabled2 ? 'ON' : 'OFF'}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">2차 알람 문구</label>
                    <input
                      type="text"
                      value={adminConfig.regularAlarm?.message2 || ''}
                      onChange={(e) =>
                        setAdminConfig({
                          ...adminConfig,
                          regularAlarm: { ...adminConfig.regularAlarm, message2: e.target.value }
                        })
                      }
                      onBlur={() => saveAdminSettings(adminConfig)}
                      placeholder="예: 오늘 숙제 제출 마감 전 한 번 더 확인해주세요!"
                      className="w-full border border-slate-300 bg-white rounded-lg px-3 py-2 text-xs text-slate-800"
                    />
                  </div>
                </div>
              </div>

              <div className="mt-5 pt-4 border-t border-slate-100">
                <p className="text-xs font-bold text-slate-700 mb-2">학생 비밀번호 초기화 (분실 시)</p>
                <div className="flex flex-wrap gap-2">
                  {STUDENTS.map((st) => (
                    <button
                      key={st}
                      onClick={async () => {
                        await setDoc(
                          doc(db, 'artifacts', appId, 'public', 'data', 'student_profiles', st),
                          { pin: '' },
                          { merge: true }
                        );
                        showToast(`${st} 학생의 비밀번호가 초기화되었습니다.`, 'info');
                      }}
                      className="px-3 py-1.5 bg-slate-100 hover:bg-rose-50 hover:text-rose-600 text-slate-700 rounded-lg text-xs font-semibold transition"
                    >
                      {st} 초기화
                    </button>
                  ))}
                </div>
              </div>
            </section>
          </div>

          <section className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm">
            <h3 className="text-base font-bold text-slate-900 mb-1">관리자 비밀번호 변경</h3>
            <p className="text-xs text-slate-500 mb-3">
              현재 설정된 관리자 비밀번호를 새 숫자 4자리로 변경합니다.
            </p>
            <div className="flex gap-2 max-w-sm">
              <input
                type="password"
                inputMode="numeric"
                maxLength={4}
                value={newAdminPin}
                onChange={(e) => setNewAdminPin(e.target.value.replace(/\D/g, ''))}
                placeholder="새 4자리 숫자"
                className="border border-slate-300 rounded-xl px-3.5 py-2 text-sm flex-1 font-bold tracking-widest"
              />
              <button
                type="button"
                onClick={handleAdminPinChange}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold transition"
              >
                변경
              </button>
            </div>
          </section>
        </main>
      )}

      {/* MODAL 1: 4자리 비밀번호 생성 / 인증 모달 */}
      {pinModal.open && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-sm w-full p-6 shadow-2xl border border-slate-100">
            <div className="flex justify-between items-center mb-4">
              <div className="p-2.5 bg-indigo-50 text-indigo-600 rounded-xl">
                <Lock className="w-5 h-5" />
              </div>
              <button
                onClick={() => setPinModal({ open: false, type: '', target: null })}
                className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <h3 className="text-lg font-bold text-slate-900">
              {pinModal.type === 'create' && `${pinModal.target} 학생 비밀번호 생성`}
              {pinModal.type === 'verify' && `${pinModal.target} 학생 비밀번호 입력`}
              {pinModal.type === 'admin' && '관리자 페이지 인증'}
            </h3>
            <p className="text-xs text-slate-500 mt-1 mb-5">
              {pinModal.type === 'create' && '본인만 사용할 4자리 숫자 비밀번호를 새로 설정해주세요.'}
              {pinModal.type === 'verify' && '본인이 설정한 4자리 숫자 비밀번호를 입력하세요.'}
              {pinModal.type === 'admin' && '관리자 비밀번호 4자리를 입력하세요.'}
            </p>

            <form onSubmit={handlePinSubmit}>
              <input
                type="password"
                inputMode="numeric"
                maxLength={4}
                autoFocus
                value={pinInput}
                onChange={(e) => {
                  setPinInput(e.target.value.replace(/\D/g, ''));
                  setPinError('');
                }}
                placeholder="••••"
                className="w-full text-center text-3xl tracking-[0.6em] font-bold py-3.5 bg-slate-50 border border-slate-300 rounded-2xl focus:outline-none focus:ring-2 focus:ring-indigo-600"
              />
              {pinError && <p className="text-xs text-rose-600 font-semibold mt-2 text-center">{pinError}</p>}

              <button
                type="submit"
                className="w-full mt-5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold py-3.5 rounded-2xl shadow-sm transition"
              >
                {pinModal.type === 'create' ? '비밀번호 저장 및 입장' : '확인'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: 관리자 트래커 셀 상세 보기 모달 */}
      {adminDetailCell && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-2xl w-full max-h-[85vh] flex flex-col shadow-2xl overflow-hidden">
            <div className="p-5 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 className="text-lg font-bold text-slate-900">
                  {adminDetailCell.student} 학생 - {adminDetailCell.date.replace('-', '월 ')}일 제출 상세
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">업로드된 사진은 7일 보관 후 자동 폐기됩니다.</p>
              </div>
              <button
                onClick={() => setAdminDetailCell(null)}
                className="p-2 bg-slate-100 hover:bg-slate-200 rounded-xl text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-5">
              {SUBJECTS.map((sub) => {
                const baseId = `${adminDetailCell.student}_${adminDetailCell.date}`;
                const photos = submissions[baseId]?.subjects?.[sub.id] || [];
                const isReq = isSubjectRequiredOnDate(adminDetailCell.student, sub.id, adminDetailCell.date);
                const isChecked = isSubjectCheckedByTeacher(adminDetailCell.student, adminDetailCell.date, sub.id);

                return (
                  <div key={sub.id} className="border border-slate-200 rounded-2xl p-4 bg-slate-50/50">
                    <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-sm text-slate-900">{sub.name}</span>
                        <span className="text-[11px] px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-600">
                          {isReq ? '필수 제출일' : '선택/격일'}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleToggleTeacherCheck(adminDetailCell.student, adminDetailCell.date, sub.id)}
                          className={`px-2.5 py-1 rounded-lg text-xs font-bold flex items-center gap-1 transition cursor-pointer ${
                            isChecked
                              ? 'bg-emerald-600 text-white shadow-2xs'
                              : 'bg-white border border-slate-300 text-slate-700 hover:bg-indigo-50 hover:border-indigo-300 hover:text-indigo-700'
                          }`}
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>{isChecked ? '확인 완료' : '확인'}</span>
                        </button>
                      </div>
                      <span
                        className={`text-xs font-bold ${
                          photos.length > 0 ? 'text-emerald-600' : 'text-slate-400'
                        }`}
                      >
                        {photos.length > 0 ? `${photos.length}장 제출됨` : '미제출'}
                      </span>
                    </div>

                    {photos.length > 0 && (
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                        {photos.map((p, idx) => (
                          <div
                            key={p.id || idx}
                            onClick={() => setPreviewImage(p)}
                            className="bg-white border border-slate-200 rounded-xl overflow-hidden cursor-zoom-in group"
                          >
                            <img src={p.url} alt="" className="w-full h-28 object-cover group-hover:opacity-90" />
                            <div className="p-2 text-[10px] text-slate-600 font-medium bg-white">
                              {formatExactTime(p.uploadedAt)}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* MODAL 3: 사진 원본 확대 보기 모달 */}
      {previewImage && (
        <div
          onClick={() => setPreviewImage(null)}
          className="fixed inset-0 bg-black/85 z-50 flex flex-col items-center justify-center p-4 cursor-zoom-out"
        >
          <img
            src={previewImage.url}
            alt="숙제 확대 보기"
            className="max-w-full max-h-[80vh] rounded-xl shadow-2xl object-contain"
          />
          <div className="mt-4 bg-white/10 backdrop-blur-md text-white px-4 py-2 rounded-full text-xs font-semibold flex items-center gap-3">
            <span>제출 시각: {formatExactTime(previewImage.uploadedAt)}</span>
            <span>|</span>
            <span>{getRetentionInfo(previewImage.uploadedAt).text}</span>
          </div>
        </div>
      )}
    </div>
  );
}
