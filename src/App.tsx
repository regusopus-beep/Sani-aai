/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  Stethoscope, 
  AlertTriangle, 
  HeartPulse, 
  Info, 
  MapPin, 
  Send, 
  RefreshCcw, 
  ShieldCheck,
  ChevronRight,
  Droplets,
  Zap,
  User,
  Lightbulb,
  ExternalLink,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  FileText,
  Layout,
  CheckCircle2,
  Circle,
  Phone,
  ArrowLeft,
  Navigation,
  Globe,
  Waves,
  Baby,
} from 'lucide-react';
import Markdown from 'react-markdown';
import { analyzeSymptoms, refineTranscript } from './services/geminiService';
import { auth, signInWithGoogle, logOut, db } from './lib/firebase';
import { onAuthStateChanged, User as FirebaseUser } from 'firebase/auth';
import { collection, addDoc, serverTimestamp, query, orderBy, limit, onSnapshot, where } from 'firebase/firestore';

type TriageLevel = 'Green' | 'Yellow' | 'Red' | null;

export default function App() {
  const [currentView, setCurrentView] = useState<'diagnosis' | 'emergencies' | 'prevention' | 'clinics' | 'about' | 'privacy' | 'terms' | 'insights' | 'covid'>('prevention');
  const [selectedPrevention, setSelectedPrevention] = useState<number | null>(null);
  const [diagnosisMode, setDiagnosisMode] = useState<'selection' | 'text' | 'form'>('selection');
  const [selectedLanguage, setSelectedLanguage] = useState<'en' | 'sw' | 'lg'>('en');

  const [user, setUser] = useState<FirebaseUser | null>(null);
  const [healthInsights, setHealthInsights] = useState<any[]>([]);
  const [assessmentHistory, setAssessmentHistory] = useState<any[]>([]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (u) => {
      setUser(u);
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (user) {
      const q = query(
        collection(db, 'assessments'), 
        where('userId', '==', user.uid), 
        orderBy('timestamp', 'desc'), 
        limit(5)
      );
      const unsubscribe = onSnapshot(q, (snapshot) => {
        const history = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        setAssessmentHistory(history);
      });
      return () => unsubscribe();
    } else {
      setAssessmentHistory([]);
    }
  }, [user]);

  useEffect(() => {
    const q = query(collection(db, 'healthInsights'), orderBy('updatedAt', 'desc'), limit(5));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      if (snapshot.empty) {
        setHealthInsights([
          { id: '1', type: 'disease_risk', title: 'Malaria Spike in Central Region', description: 'Recent heavy rains have increased mosquito breeding. Use treated nets nightly.', severity: 'High', region: 'Central' },
          { id: '2', type: 'trending_symptom', title: 'Seasonal Respiratory Issues', description: 'Increase in reports of dry cough and mild fever among school-age children.', severity: 'Medium', region: 'Nationwide' }
        ]);
      } else {
        const insights = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        setHealthInsights(insights);
      }
    }, (error) => {
      console.warn("Firestore listener error (probably starting up):", error);
      // Fallback data if DB is empty or restricted
      setHealthInsights([
        { id: '1', type: 'disease_risk', title: 'Malaria Spike in Central Region', description: 'Recent heavy rains have increased mosquito breeding. Use treated nets nightly.', severity: 'High', region: 'Central' },
        { id: '2', type: 'trending_symptom', title: 'Seasonal Respiratory Issues', description: 'Increase in reports of dry cough and mild fever among school-age children.', severity: 'Medium', region: 'Nationwide' }
      ]);
    });
    return () => unsubscribe();
  }, []);

  const navigateTo = (view: 'diagnosis' | 'emergencies' | 'prevention' | 'clinics' | 'about' | 'privacy' | 'terms' | 'insights' | 'covid') => {
    setCurrentView(view);
    setSelectedPrevention(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const [userLocation, setUserLocation] = useState<{lat: number, lng: number} | null>(null);
  const [isLocating, setIsLocating] = useState(false);
  const [input, setInput] = useState('');
  const inputRef = useRef(input);
  
  useEffect(() => {
    inputRef.current = input;
  }, [input]);

  const [formData, setFormData] = useState({
    fever: false,
    headache: false,
    shivering: false,
    jointPain: false,
    diarrhea: false,
    vomiting: false,
    difficultyBreathing: false,
    rash: false,
    yellowEyes: false,
    redEyes: false,
    bodyWeakness: false,
    cough: false,
    snakeBite: false,
    duration: '1',
    ageGroup: 'adult'
  });
  const [isLoading, setIsLoading] = useState(false);
  const [response, setResponse] = useState<string | null>(null);
  const [triageLevel, setTriageLevel] = useState<TriageLevel>(null);
  const [caseId, setCaseId] = useState<string | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const resultsRef = useRef<HTMLDivElement>(null);
  const recognitionRef = useRef<any>(null);
  const speechRef = useRef<SpeechSynthesisUtterance | null>(null);

  useEffect(() => {
    if (recognitionRef.current) {
      if (selectedLanguage === 'sw') {
        recognitionRef.current.lang = 'sw-KE';
      } else {
        recognitionRef.current.lang = 'en-US';
      }
    }
  }, [selectedLanguage]);

  useEffect(() => {
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (SpeechRecognition) {
      recognitionRef.current = new SpeechRecognition();
      recognitionRef.current.continuous = true;
      recognitionRef.current.interimResults = true;

      recognitionRef.current.onresult = (event: any) => {
        let transcript = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          transcript += event.results[i][0].transcript;
        }
        setInput(prev => prev + ' ' + transcript);
      };

      recognitionRef.current.onend = async () => {
        setIsRecording(false);
        // Automatically refine the transcript once recording stops if it has content
        if (inputRef.current.trim().length > 10) {
          setIsLoading(true);
          try {
            const refined = await refineTranscript(inputRef.current, selectedLanguage);
            setInput(refined);
          } catch (err) {
            console.error(err);
          } finally {
            setIsLoading(false);
          }
        }
      };

      recognitionRef.current.onerror = (event: any) => {
        console.error('Speech recognition error', event.error);
        setIsRecording(false);
      };
    }
  }, []);

  const toggleRecording = () => {
    if (isRecording) {
      recognitionRef.current?.stop();
    } else {
      if (recognitionRef.current) {
        setIsRecording(true);
        recognitionRef.current.start();
      } else {
        alert('Speech recognition is not supported in this browser.');
      }
    }
  };

  const toggleSpeech = () => {
    if (isSpeaking) {
      window.speechSynthesis.cancel();
      setIsSpeaking(false);
    } else if (response) {
      const utterance = new SpeechSynthesisUtterance(response);
      
      // Set language for TTS
      if (selectedLanguage === 'sw') {
        utterance.lang = 'sw-KE';
      } else if (selectedLanguage === 'en') {
        utterance.lang = 'en-US';
      }
      
      utterance.onend = () => setIsSpeaking(false);
      speechRef.current = utterance;
      setIsSpeaking(true);
      window.speechSynthesis.speak(utterance);
    }
  };

  const handleCheck = async () => {
    let query = input;
    
    if (diagnosisMode === 'form') {
      const selectedSymptoms = Object.entries(formData)
        .filter(([key, val]) => val === true && key !== 'duration' && key !== 'ageGroup')
        .map(([key]) => key.replace(/([A-Z])/g, ' $1').toLowerCase());
      
      query = `I am reporting symptoms for a ${formData.ageGroup}. 
      Symptoms: ${selectedSymptoms.length > 0 ? selectedSymptoms.join(', ') : 'No specific symptoms selected'}. 
      Duration: It has been going on for ${formData.duration} days. 
      ${formData.snakeBite ? 'A snake bite was involved.' : ''} 
      Please provide a triage analysis in ${selectedLanguage === 'sw' ? 'Swahili' : selectedLanguage === 'lg' ? 'Luganda' : 'English'}.`;
    } else {
      query = `${input}. Please respond in ${selectedLanguage === 'sw' ? 'Swahili' : selectedLanguage === 'lg' ? 'Luganda' : 'English'}.`;
    }

    if (!query.trim() && diagnosisMode === 'text') return;
    setIsLoading(true);
    setResponse(null);
    setTriageLevel(null);
    const newCaseId = `UG-${Math.floor(1000 + Math.random() * 9000)}`;
    setCaseId(newCaseId);

    try {
      const res = await analyzeSymptoms(query);
      setResponse(res);
      
      let level: TriageLevel = 'Green';
      if (res.includes('[Red: Immediate Emergency]') || res.includes('EMERGENCY ACTION REQUIRED')) {
        level = 'Red';
      } else if (res.includes('[Yellow: See a doctor soon]')) {
        level = 'Yellow';
      }
      setTriageLevel(level);

      // Save to Firestore if user is authenticated
      if (auth.currentUser) {
        await addDoc(collection(db, 'assessments'), {
          userId: auth.currentUser.uid,
          symptoms: query,
          responseText: res,
          triageLevel: level,
          caseId: newCaseId,
          language: selectedLanguage,
          timestamp: serverTimestamp()
        });
      }
    } catch (error) {
      console.error(error);
      setResponse("Sorry, I encountered an error. Please try again or seek professional help.");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (response && resultsRef.current) {
      resultsRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [response]);

  const quickActions = [
    { label: 'Fever & Headaches', query: 'I have a high fever, severe headache, and joint pain. It started 3 days ago.' },
    { label: 'Snake Bite', query: 'I was just bitten by a snake on my lower leg. It is dark with light stripes.' },
    { label: 'Stomach Pain & Diarrhea', query: 'I have severe stomach cramps and watery diarrhea. I feel very dehydrated.' },
    { label: 'Breathing Difficulty', query: 'I am finding it very hard to breathe and my chest feels tight.' },
  ];

  const preventionCards = [
    { 
      title: 'Malaria Prevention', 
      desc: 'Learn how to protect yourself from mosquitoes', 
      icon: <Droplets className="w-6 h-6" />, 
      color: 'bg-emerald-100 text-emerald-600',
      detail: 'Malaria is the leading cause of sickness in Uganda. Always sleep under a long-lasting insecticide-treated net. Fill in stagnant water around your home and clear tall grass where mosquitoes breed.',
      steps: [
        'Sleep under a treated mosquito net every night.',
        'Wear long-sleeved clothes in the evening.',
        'Use mosquito repellent on exposed skin.',
        'Consult a doctor immediately if you have a fever.'
      ]
    },
    { 
      title: 'Diabetes Prevention', 
      desc: 'Adopt healthy eating habits', 
      icon: <HeartPulse className="w-6 h-6" />, 
      color: 'bg-red-100 text-red-600',
      detail: 'Reduce sugar intake, exercise 30 mins daily, and choose traditional whole foods like matooke and greens. Avoid processed snacks and sugary sodas.',
      steps: [
        'Eat more vegetables and traditional whole grains.',
        'Walk at least 30 minutes every day.',
        'Limit sugary drinks and salt intake.',
        'Monitor your weight regularly.'
      ]
    },
    { 
      title: 'Snake Bite Safety', 
      desc: 'Act quickly in case of a bite', 
      icon: <Zap className="w-6 h-6" />, 
      color: 'bg-amber-100 text-amber-600',
      detail: 'If bitten, stay still to slow venom spread. Do not cut the wound or try to suck out venom. Get to a clinic immediately. Wearing boots in high grass can prevent bites.',
      steps: [
        'Stay calm and minimize movement.',
        'Keep the bitten limb below heart level.',
        'Remove restrictive clothing or jewelry.',
        'Get to the nearest hospital immediately.'
      ]
    },
    { 
      title: 'Child Safety', 
      desc: 'Keep your children safe at home', 
      icon: <ShieldCheck className="w-6 h-6" />, 
      color: 'bg-blue-100 text-blue-600',
      detail: 'Keep chemicals, medicine, and kerosene out of reach. Supervise children near water or open fires. Ensure they are up to date on all immunizations.',
      steps: [
        'Store chemicals in high, locked cabinets.',
        'Keep medicines in a dedicated box out of reach.',
        'Always supervise children near cooking fires.',
        'Ensure the home area is free of sharp objects.'
      ]
    },
    { 
      title: 'Cholera Prevention', 
      desc: 'Clean water and hygiene practices', 
      icon: <Waves className="w-6 h-6" />, 
      color: 'bg-cyan-100 text-cyan-600',
      detail: 'Cholera is a waterborne disease that spreads rapidly. Always boil or treat your drinking water. Wash hands with soap and clean water regularly, especially before eating and after using the latrine.',
      steps: [
        'Boil all drinking water or use water treatment tablets.',
        'Wash hands frequently with soap and clean water.',
        'Ensure food is cooked thoroughly and served hot.',
        'Use clean latrines and keep them covered.'
      ]
    },
    { 
      title: 'Maternal Health', 
      desc: 'Care during and after pregnancy', 
      icon: <Baby className="w-6 h-6" />, 
      color: 'bg-pink-100 text-pink-600',
      detail: 'Regular antenatal care (ANC) is vital for the health of both mother and baby. Attend at least four ANC visits during pregnancy. Delivery should always take place at a health facility under the care of a skilled birth attendant.',
      steps: [
        'Visit a health facility as soon as you think you are pregnant.',
        'Attend all scheduled antenatal appointments.',
        'Eat a balanced diet rich in iron and folates.',
        'Have a birth plan ready, including transport to the hospital.'
      ]
    },
  ];

  const ugandaHospitals = [
    { name: 'Mulago National Referral Hospital', address: 'Mulago Hill, Kampala', phone: '+256 414 554001', type: 'Public', lat: 0.3384, lng: 32.5761 },
    { name: 'Lubaga Hospital', address: 'Lubaga Road, Kampala', phone: '+256 414 270225', type: 'Private-Not-For-Profit', lat: 0.3014, lng: 32.5511 },
    { name: 'St. Francis Hospital Nsambya', address: 'Nsambya Estate Road, Kampala', phone: '+256 414 267012', type: 'Private-Not-For-Profit', lat: 0.2978, lng: 32.5878 },
    { name: 'Mengo Hospital', address: 'Namirembe Road, Kampala', phone: '+256 414 270222', type: 'Private-Not-For-Profit', lat: 0.3136, lng: 32.5594 },
    { name: 'Nakasero Hospital', address: 'Akii Bua Road, Kampala', phone: '+256 414 346900', type: 'Private', lat: 0.3247, lng: 32.5811 },
    { name: 'Case Hospital', address: 'Buganda Road, Kampala', phone: '+256 414 250362', type: 'Private', lat: 0.3206, lng: 32.5784 },
    { name: 'IHK (International Hospital Kampala)', address: 'Namuwongo, Kampala', phone: '+256 312 200400', type: 'Private', lat: 0.2975, lng: 32.6078 },
  ];

  const requestLocation = () => {
    setIsLocating(true);
    if ("geolocation" in navigator) {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          setUserLocation({
            lat: position.coords.latitude,
            lng: position.coords.longitude
          });
          setIsLocating(false);
        },
        (error) => {
          console.error("Error getting location:", error);
          setIsLocating(false);
          alert("Could not get your location. Showing general hospital list.");
        }
      );
    } else {
      setIsLocating(false);
      alert("Geolocation is not supported by your browser.");
    }
  };

  const calculateDistance = (lat1: number, lon1: number, lat2: number, lon2: number) => {
    const R = 6371; // km
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
              Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * 
              Math.sin(dLon / 2) * Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return (R * c).toFixed(1);
  };

  const sortedHospitals = userLocation 
    ? [...ugandaHospitals].sort((a, b) => {
        const distA = parseFloat(calculateDistance(userLocation.lat, userLocation.lng, a.lat, a.lng));
        const distB = parseFloat(calculateDistance(userLocation.lat, userLocation.lng, b.lat, b.lng));
        return distA - distB;
      })
    : ugandaHospitals;

  return (
    <div className="min-h-screen bg-blue-50/50 text-slate-900 font-sans flex flex-col">
      {/* Simulation Warning Bar - Minimized */}
      <div className="bg-blue-600/10 text-blue-700 py-2 text-center border-b border-blue-100 sticky top-0 z-[100] backdrop-blur-md">
        <p className="text-[10px] sm:text-xs font-bold flex items-center justify-center gap-1.5 px-4">
          <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0" />
          <span>PROTOTYPE SIMULATION: NOT FOR MEDICAL USE. ALWAYS CONSULT A PROFESSIONAL.</span>
        </p>
      </div>

      {/* Language Selector & Auth - Professional Placement */}
      <div className="flex flex-col md:flex-row items-center gap-4 md:absolute md:top-8 md:right-8 z-[90] mt-4 md:mt-0 px-4">
        {user ? (
          <div className="flex items-center gap-3 bg-white/90 backdrop-blur-sm p-1 pr-4 rounded-full border border-blue-100 shadow-sm transition-all hover:shadow-md">
            <div className="w-8 h-8 rounded-full overflow-hidden border-2 border-blue-200 flex-shrink-0">
               {user.photoURL ? <img src={user.photoURL} alt="" referrerPolicy="no-referrer" /> : <User className="w-full h-full p-1.5 text-blue-400" />}
            </div>
            <div className="flex flex-col">
              <span className="text-[9px] font-black uppercase tracking-widest text-blue-400 leading-none">Logged In</span>
              <span className="text-[10px] font-bold text-blue-700 leading-tight truncate max-w-[80px]">{user.displayName?.split(' ')[0]}</span>
            </div>
            <button onClick={() => logOut()} className="ml-2 p-1.5 hover:bg-blue-100 rounded-full group transition-colors">
              <VolumeX className="w-3.5 h-3.5 text-blue-300 group-hover:text-blue-600" />
            </button>
          </div>
        ) : (
          <button 
            onClick={() => signInWithGoogle()}
            className="flex items-center gap-2 px-5 py-2 bg-white/90 backdrop-blur-sm rounded-full border border-blue-100 shadow-sm text-[10px] font-black uppercase tracking-widest text-blue-600 hover:bg-blue-600 hover:text-white transition-all active:scale-95"
          >
            <Globe className="w-3.5 h-3.5" />
            Sign In with Google
          </button>
        )}
        
        <div className="flex gap-1 bg-white/90 backdrop-blur-sm p-1 rounded-full border border-blue-100 shadow-sm">
          <button 
            onClick={() => setSelectedLanguage('en')}
            className={`px-4 py-1.5 rounded-full text-[10px] font-black uppercase tracking-widest transition-all ${selectedLanguage === 'en' ? 'bg-blue-600 text-white shadow-md' : 'text-blue-400 hover:text-blue-900'}`}
          >
            EN
          </button>
          <button 
            onClick={() => setSelectedLanguage('sw')}
            className={`px-4 py-1.5 rounded-full text-[10px] font-black uppercase tracking-widest transition-all ${selectedLanguage === 'sw' ? 'bg-blue-600 text-white shadow-md' : 'text-blue-400 hover:text-blue-900'}`}
          >
            SW
          </button>
          <button 
            onClick={() => setSelectedLanguage('lg')}
            className={`px-4 py-1.5 rounded-full text-[10px] font-black uppercase tracking-widest transition-all ${selectedLanguage === 'lg' ? 'bg-blue-600 text-white shadow-md' : 'text-blue-400 hover:text-blue-900'}`}
          >
            LG
          </button>
        </div>
      </div>

      {/* Main Header / Branding */}
      <header className="text-center py-16 space-y-6">
        <div className="flex justify-center relative">
          <div className="w-24 h-24 bg-white rounded-[2.5rem] flex items-center justify-center shadow-2xl shadow-blue-200/50 border border-blue-50 relative z-10">
            <Stethoscope className="w-12 h-12 text-blue-600" />
          </div>
          <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-48 h-48 bg-blue-300 rounded-full blur-3xl opacity-20 animate-pulse" />
        </div>
        <div className="space-y-3 px-4">
          <h1 className="text-6xl font-black tracking-tight text-blue-900">SaniAI</h1>
          <div className="flex flex-col gap-1">
            <p className="text-blue-700 font-bold text-lg">
              {selectedLanguage === 'sw' ? 'Msaidizi wako mwerevu wa afya' : selectedLanguage === 'lg' ? 'Omubeezi Wo ow’ebyobulamu' : 'Your intelligent health assistant'}
            </p>
            <p className="text-blue-400 font-semibold tracking-wider text-sm uppercase">
              {selectedLanguage === 'sw' ? 'Pamoja kwa Afrika salama' : selectedLanguage === 'lg' ? 'Wamu olw’Africa ennyonjo' : 'East Africa Regional Support'}
            </p>
          </div>
        </div>
      </header>

      {/* Navigation Tabs - Floating & Modern */}
      <div className="max-w-4xl mx-auto w-full px-4 mb-16 relative z-[80]">
        <div className="bg-white/70 backdrop-blur-xl p-2 rounded-[2.5rem] flex flex-wrap justify-center gap-2 border border-blue-100 shadow-xl shadow-blue-200/20">
          <button 
            onClick={() => { navigateTo('diagnosis'); }}
            className={`flex-1 min-w-[110px] py-4 px-4 rounded-[1.8rem] text-[10px] md:text-xs font-black uppercase tracking-widest transition-all ${currentView === 'diagnosis' ? 'bg-blue-600 text-white shadow-lg shadow-blue-300 scale-[1.02]' : 'text-blue-400/80 hover:bg-blue-50'}`}
          >
            Diagnosis
          </button>
          <button 
            onClick={() => { navigateTo('clinics'); }}
            className={`flex-1 min-w-[110px] py-4 px-4 rounded-[1.8rem] text-[10px] md:text-xs font-black uppercase tracking-widest transition-all ${currentView === 'clinics' ? 'bg-blue-600 text-white shadow-lg shadow-blue-300 scale-[1.02]' : 'text-blue-400/80 hover:bg-blue-50'}`}
          >
            Clinics
          </button>
          <button 
            onClick={() => { navigateTo('emergencies'); }}
            className={`flex-1 min-w-[110px] py-4 px-4 rounded-[1.8rem] text-[10px] md:text-xs font-black uppercase tracking-widest transition-all ${currentView === 'emergencies' ? 'bg-blue-600 text-white shadow-lg shadow-blue-300 scale-[1.02]' : 'text-blue-400/80 hover:bg-blue-50'}`}
          >
            Contacts
          </button>
          <button 
            onClick={() => { navigateTo('prevention'); }}
            className={`flex-1 min-w-[110px] py-4 px-4 rounded-[1.8rem] text-[10px] md:text-xs font-black uppercase tracking-widest transition-all ${currentView === 'prevention' ? 'bg-blue-600 text-white shadow-lg shadow-blue-300 scale-[1.02]' : 'text-blue-400/80 hover:bg-blue-50'}`}
          >
            Prevention
          </button>
          <button 
            onClick={() => { navigateTo('insights'); }}
            className={`flex-1 min-w-[110px] py-4 px-4 rounded-[1.8rem] text-[10px] md:text-xs font-black uppercase tracking-widest transition-all ${currentView === 'insights' ? 'bg-blue-600 text-white shadow-lg shadow-blue-300 scale-[1.02]' : 'text-blue-400/80 hover:bg-blue-50'}`}
          >
            Insights
          </button>
          <button 
            onClick={() => { navigateTo('covid'); }}
            className={`flex-1 min-w-[110px] py-4 px-4 rounded-[1.8rem] text-[10px] md:text-xs font-black uppercase tracking-widest transition-all ${currentView === 'covid' ? 'bg-blue-600 text-white shadow-lg shadow-blue-300 scale-[1.02]' : 'text-blue-400/80 hover:bg-blue-50'}`}
          >
            COVID-19
          </button>
        </div>
      </div>

      {/* Content Area */}
      <div className="max-w-4xl mx-auto w-full px-4 flex-1">
        <AnimatePresence mode="wait">
          {currentView === 'prevention' && (
            <motion.div
              key="prevention"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="space-y-8 pb-20"
            >
              <div className="flex flex-col items-center mb-12">
                {selectedPrevention !== null && (
                  <button 
                    onClick={() => setSelectedPrevention(null)}
                    className="self-start flex items-center gap-2 text-blue-600 font-bold mb-6 hover:translate-x-[-4px] transition-transform"
                  >
                    <ArrowLeft className="w-4 h-4" /> Back to list
                  </button>
                )}
                <h2 className="text-3xl md:text-5xl font-black text-blue-900 text-center tracking-tight leading-tight px-4">
                  {selectedPrevention !== null ? preventionCards[selectedPrevention].title : 'Protect Your Health and Your Family'}
                </h2>
                {selectedPrevention === null && (
                  <p className="text-blue-500/70 font-medium mt-4 text-center max-w-lg">
                    Discover essential health tips and practices to keep you and your loved ones safe in East Africa.
                  </p>
                )}
              </div>
              
              {selectedPrevention === null ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-6 max-w-4xl mx-auto">
                  {preventionCards.map((card, idx) => (
                    <motion.div
                      key={idx}
                      whileHover={{ y: -4 }}
                      onClick={() => setSelectedPrevention(idx)}
                      className="group bg-white p-6 rounded-[2.5rem] border-2 border-blue-100 shadow-sm hover:shadow-xl hover:border-blue-400 transition-all flex items-center gap-5 cursor-pointer"
                    >
                      <div className="bg-blue-600 w-14 h-14 md:w-16 md:h-16 rounded-3xl flex items-center justify-center flex-shrink-0 shadow-lg shadow-blue-100 group-hover:scale-110 transition-transform">
                        {React.cloneElement(card.icon as React.ReactElement<any>, { className: "w-7 h-7 md:w-8 md:h-8 text-white" })}
                      </div>
                      <div className="flex-1">
                        <h3 className="text-xl md:text-2xl font-bold text-blue-900 mb-0.5">{card.title}</h3>
                        <p className="text-blue-500/70 text-sm md:text-base font-medium leading-tight">{card.desc}</p>
                      </div>
                      <ChevronRight className="w-5 h-5 text-blue-300 group-hover:text-blue-600 transition-colors" />
                    </motion.div>
                  ))}
                </div>
              ) : (
                <div className="max-w-2xl mx-auto space-y-8">
                   <div className="bg-white rounded-[3.5rem] border-2 border-blue-50 p-8 md:p-12 shadow-2xl shadow-blue-100/20 relative overflow-hidden">
                     <div className="absolute top-0 left-0 w-full h-2 bg-blue-600" />
                     
                     <div className="flex items-center gap-4 mb-8">
                       <div className="bg-blue-50 text-blue-600 w-12 h-12 rounded-2xl flex items-center justify-center">
                         {React.cloneElement(preventionCards[selectedPrevention].icon as React.ReactElement<any>, { className: "w-6 h-6" })}
                       </div>
                       <div className="uppercase tracking-[0.2em] text-[10px] font-black text-blue-600">Prevention Guide</div>
                     </div>

                     <div className="space-y-6">
                       <p className="text-xl md:text-2xl text-blue-900/80 font-bold leading-relaxed">
                         {preventionCards[selectedPrevention].detail}
                       </p>
                       
                       <div className="space-y-4 pt-8 border-t border-blue-50">
                         <h4 className="font-black text-lg text-blue-900">Key Steps to Follow:</h4>
                         <div className="grid gap-4">
                           {preventionCards[selectedPrevention].steps?.map((step, sIdx) => (
                             <div key={sIdx} className="flex gap-4 p-4 bg-blue-50/30 rounded-2xl border border-blue-100/50">
                               <div className="w-6 h-6 bg-blue-600 text-white rounded-full flex items-center justify-center text-[10px] font-black shrink-0 mt-0.5">{sIdx + 1}</div>
                               <p className="text-blue-800 font-bold text-base">{step}</p>
                             </div>
                           ))}
                         </div>
                       </div>
                     </div>
                   </div>

                   <div className="bg-blue-600 rounded-[2.5rem] p-8 text-white flex flex-col md:flex-row items-center gap-6 shadow-xl shadow-blue-100">
                     <div className="w-16 h-16 bg-white/20 rounded-full flex items-center justify-center shrink-0">
                       <Info className="w-8 h-8 text-white" />
                     </div>
                     <div className="text-center md:text-left">
                       <h4 className="font-black text-xl mb-1">Need specific help?</h4>
                       <p className="text-white/80 font-medium">Use our AI assessment for a personalized health analysis based on your current symptoms.</p>
                     </div>
                     <button 
                      onClick={() => {
                        setCurrentView('diagnosis');
                        setSelectedPrevention(null);
                      }}
                      className="bg-white text-blue-600 px-6 py-3 rounded-2xl font-black text-sm uppercase tracking-wider hover:bg-slate-100 transition-colors whitespace-nowrap"
                     >
                       Try AI Assistant
                     </button>
                   </div>
                </div>
              )}
            </motion.div>
          )}

          {currentView === 'diagnosis' && (
            <motion.div
              key="diagnosis"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="space-y-8 pb-20"
            >
              {/* Emergency Quick Action */}
              <div className="max-w-xl mx-auto w-full">
                <a 
                  href="tel:999" 
                  className="w-full flex items-center justify-between p-6 bg-[#E54D3D] text-white rounded-3xl shadow-xl shadow-red-100 hover:scale-[1.02] transition-all group"
                >
                  <div className="flex items-center gap-4">
                    <div className="bg-white/20 p-3 rounded-2xl group-hover:bg-white/30 transition-all">
                      <Phone className="w-6 h-6 animate-pulse" />
                    </div>
                    <div className="text-left">
                      <p className="font-black text-xl tracking-tight uppercase">Emergency Call 999</p>
                      <p className="text-white/80 text-xs font-bold">Severe accidents, immediate danger</p>
                    </div>
                  </div>
                  <ChevronRight className="w-6 h-6 opacity-50" />
                </a>
              </div>

              {diagnosisMode === 'selection' ? (
                <div className="grid gap-6 max-w-2xl mx-auto mt-12 pb-20">
                  <h2 className="text-4xl font-black text-blue-900 text-center mb-8">Choose Assessment Method</h2>
                  <button 
                    onClick={() => setDiagnosisMode('text')}
                    className="flex items-center gap-6 p-10 bg-white border-2 border-blue-50 rounded-[3rem] shadow-sm hover:shadow-2xl hover:border-blue-400 transition-all text-left group"
                  >
                    <div className="w-20 h-20 bg-blue-50 text-blue-500 rounded-[2rem] flex items-center justify-center group-hover:bg-blue-600 group-hover:text-white transition-all shadow-blue-100 shadow-lg">
                      <Layout className="w-10 h-10" />
                    </div>
                    <div className="flex-1">
                      <h3 className="text-3xl font-bold text-blue-900 mb-2">AI Assistant</h3>
                      <p className="text-blue-500/70 font-medium leading-relaxed text-lg">Speak or type your symptoms naturally. Our AI will analyze them for you.</p>
                    </div>
                    <ChevronRight className="w-8 h-8 text-blue-200 group-hover:text-blue-600 transition-colors" />
                  </button>

                  <button 
                    onClick={() => setDiagnosisMode('form')}
                    className="flex items-center gap-6 p-10 bg-white border-2 border-blue-50 rounded-[3rem] shadow-sm hover:shadow-2xl hover:border-blue-400 transition-all text-left group"
                  >
                    <div className="w-20 h-20 bg-blue-50 text-blue-500 rounded-[2rem] flex items-center justify-center group-hover:bg-blue-600 group-hover:text-white transition-all shadow-blue-100 shadow-lg">
                      <FileText className="w-10 h-10" />
                    </div>
                    <div className="flex-1">
                      <h3 className="text-3xl font-bold text-blue-900 mb-2">Health Checklist</h3>
                      <p className="text-blue-500/70 font-medium leading-relaxed text-lg">Systematic symptom review. Ideal if you are unsure how to describe your pain.</p>
                    </div>
                    <ChevronRight className="w-8 h-8 text-blue-200 group-hover:text-blue-600 transition-colors" />
                  </button>

                  {user && assessmentHistory.length > 0 && (
                    <div className="mt-16 space-y-8">
                      <div className="flex items-center justify-between px-4">
                        <h3 className="text-2xl font-black text-blue-900">Your Recent Assessments</h3>
                        <div className="w-2 h-2 bg-blue-500 rounded-full animate-pulse" />
                      </div>
                      <div className="grid gap-4">
                        {assessmentHistory.map((item, i) => (
                          <motion.div
                            key={item.id}
                            initial={{ opacity: 0, y: 10 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ delay: i * 0.1 }}
                            className="bg-white p-6 rounded-[2.5rem] border border-blue-50 flex items-center justify-between shadow-sm hover:shadow-xl transition-all group"
                          >
                            <div className="flex items-center gap-6">
                              <div className={`w-14 h-14 rounded-2xl flex items-center justify-center shrink-0 ${item.triageLevel === 'Red' ? 'bg-red-50 text-red-500' : item.triageLevel === 'Yellow' ? 'bg-amber-50 text-amber-500' : 'bg-blue-50 text-blue-500'}`}>
                                 {item.triageLevel === 'Red' ? <AlertTriangle className="w-7 h-7" /> : item.triageLevel === 'Yellow' ? <HeartPulse className="w-7 h-7" /> : <ShieldCheck className="w-7 h-7" />}
                              </div>
                              <div>
                                <p className="text-blue-900 font-bold text-lg line-clamp-1 max-w-[200px]">{item.symptoms}</p>
                                <div className="flex items-center gap-3 mt-1.5">
                                  <span className="text-[10px] font-black uppercase tracking-widest text-blue-400/60">{item.caseId}</span>
                                  <span className="text-[10px] font-black uppercase tracking-widest text-blue-200">•</span>
                                  <span className="text-[10px] font-black uppercase tracking-widest text-blue-400/60">
                                    {item.timestamp?.toDate ? item.timestamp.toDate().toLocaleDateString() : 'Just now'}
                                  </span>
                                </div>
                              </div>
                            </div>
                            <button 
                              onClick={() => { 
                                setResponse(item.responseText); 
                                setTriageLevel(item.triageLevel); 
                                setCaseId(item.caseId);
                                resultsRef.current?.scrollIntoView({ behavior: 'smooth' });
                              }}
                              className="bg-blue-50 text-blue-600 px-6 py-3 rounded-2xl text-[11px] font-black uppercase tracking-widest hover:bg-blue-600 hover:text-white transition-all shadow-sm"
                            >
                              View Result
                            </button>
                          </motion.div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="bg-white border-2 border-blue-50 rounded-[3.5rem] p-10 shadow-2xl shadow-blue-200/20 relative overflow-hidden">
                  <div className="absolute top-0 left-0 w-full h-2 bg-gradient-to-r from-blue-400 via-blue-600 to-blue-400" />
                  
                  <div className="flex flex-col md:flex-row justify-between items-center mb-10 gap-6">
                    <div className="flex items-center gap-5">
                      <button 
                        onClick={() => setDiagnosisMode('selection')}
                        className="p-3 hover:bg-blue-50 rounded-2xl transition-all text-blue-400"
                        title="Back to selection"
                      >
                        <ArrowLeft className="w-6 h-6" />
                      </button>
                      <div>
                        <h2 className="text-3xl font-black text-blue-900">Symptom Assessment</h2>
                        <p className="text-[10px] font-bold text-blue-400 uppercase tracking-widest mt-1.5">
                          {selectedLanguage === 'sw' ? 'Msaada kwa Kiswahili unapatikana' : selectedLanguage === 'lg' ? 'Kuyambibwa mu Luganda weeri' : 'Assessment in English, Swahili & Luganda'}
                        </p>
                      </div>
                    </div>
                    <div className="flex bg-blue-50/50 p-1.5 rounded-2xl border border-blue-100">
                      <button 
                        onClick={() => setDiagnosisMode('text')}
                        className={`flex items-center gap-2 px-6 py-2.5 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all ${diagnosisMode === 'text' ? 'bg-white text-blue-600 shadow-md' : 'text-blue-300'}`}
                      >
                        <Layout className="w-4 h-4" />
                        AI Assistance
                      </button>
                      <button 
                        onClick={() => setDiagnosisMode('form')}
                        className={`flex items-center gap-2 px-6 py-2.5 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all ${diagnosisMode === 'form' ? 'bg-white text-blue-600 shadow-md' : 'text-blue-300'}`}
                      >
                        <FileText className="w-4 h-4" />
                        Form Helper
                      </button>
                    </div>
                  </div>

                  {diagnosisMode === 'text' ? (
                    <div className="space-y-6">
                      <div className="flex flex-col sm:flex-row items-center gap-4 bg-slate-50 p-6 rounded-[2rem] border border-slate-100">
                        <div className="w-16 h-16 bg-white rounded-2xl flex items-center justify-center shrink-0 border border-slate-200 shadow-sm relative overflow-hidden">
                           <User className="h-8 w-8 text-blue-500 relative z-10" />
                           <div className="absolute top-0 left-0 w-full h-full bg-blue-50/50" />
                        </div>
                        <div className="flex-1 text-center sm:text-left">
                          <p className="text-slate-700 font-bold mb-1">How can I help you today?</p>
                          <p className="text-slate-400 text-[10px] font-black uppercase tracking-widest">Type your symptoms or use voice typing</p>
                        </div>
                      </div>

                      <div className="relative group">
                        <textarea 
                          value={input}
                          onChange={(e) => setInput(e.target.value)}
                          placeholder="Example: I've had a sharp fever and headache since yesterday morning..."
                          className="w-full bg-white border-2 border-slate-100 rounded-[2.5rem] p-8 text-lg font-medium text-slate-700 placeholder:text-slate-300 focus:border-blue-400 focus:outline-none transition-all min-h-[220px] shadow-sm group-hover:shadow-md"
                        />
                        <div className="absolute bottom-6 left-6">
                           <button 
                            onClick={toggleRecording}
                            className={`p-4 rounded-2xl transition-all shadow-lg ${isRecording ? 'bg-red-500 text-white animate-pulse' : 'bg-slate-100 text-slate-400 hover:bg-slate-200'}`}
                           >
                             <Mic className="w-5 h-5" />
                           </button>
                        </div>
                        <div className="absolute bottom-6 right-6">
                           <button 
                            onClick={handleCheck}
                            disabled={isLoading || !input}
                            className="bg-blue-600 text-white px-8 py-4 rounded-2xl font-black text-xs uppercase tracking-[0.2em] shadow-xl shadow-blue-100 hover:bg-blue-700 transition-all disabled:opacity-50 disabled:shadow-none flex items-center gap-3"
                          >
                            {isLoading ? (
                              <RefreshCcw className="w-4 h-4 animate-spin" />
                            ) : (
                              <>
                                <span className="hidden sm:inline">Analyze Now</span>
                                <span className="sm:hidden">Analyze</span>
                                <Send className="w-4 h-4" />
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : (
                  <div className="space-y-6">
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                      {Object.keys(formData).filter(k => typeof formData[k as keyof typeof formData] === 'boolean').map((symptom) => (
                        <button
                          key={symptom}
                          onClick={() => setFormData(prev => ({ ...prev, [symptom]: !prev[symptom as keyof typeof formData] }))}
                          className={`flex items-center gap-3 p-4 rounded-2xl border-2 transition-all ${formData[symptom as keyof typeof formData] ? 'border-blue-500 bg-blue-50 text-blue-700' : 'border-slate-100 bg-slate-50 text-slate-600 hover:border-slate-200'}`}
                        >
                          {formData[symptom as keyof typeof formData] ? <CheckCircle2 className="w-5 h-5" /> : <Circle className="w-5 h-5" />}
                          <span className="text-sm font-bold capitalize">{symptom.replace(/([A-Z])/g, ' $1')}</span>
                        </button>
                      ))}
                    </div>

                    <div className="flex flex-wrap gap-6 items-center p-6 bg-slate-50 rounded-2xl border border-slate-100">
                      <div className="space-y-2">
                        <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Duration (Days)</label>
                        <select 
                          value={formData.duration}
                          onChange={(e) => setFormData(prev => ({ ...prev, duration: e.target.value }))}
                          className="block w-32 p-2 bg-white border border-slate-200 rounded-lg text-sm font-bold outline-none focus:ring-2 focus:ring-blue-500/20"
                        >
                          {[1,2,3,4,5,6,7,10,14].map(d => <option key={d} value={d}>{d} {d === 1 ? 'Day' : 'Days'}</option>)}
                        </select>
                      </div>

                      <div className="space-y-2">
                        <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Patient Age Group</label>
                        <div className="flex gap-2">
                          <button 
                            onClick={() => setFormData(prev => ({ ...prev, ageGroup: 'adult' }))}
                            className={`px-4 py-2 rounded-lg text-xs font-bold transition-all ${formData.ageGroup === 'adult' ? 'bg-blue-600 text-white shadow-md' : 'bg-white text-slate-500 border border-slate-200'}`}
                          >
                            Adult
                          </button>
                          <button 
                            onClick={() => setFormData(prev => ({ ...prev, ageGroup: 'child' }))}
                            className={`px-4 py-2 rounded-lg text-xs font-bold transition-all ${formData.ageGroup === 'child' ? 'bg-blue-600 text-white shadow-md' : 'bg-white text-slate-500 border border-slate-200'}`}
                          >
                            Child
                          </button>
                        </div>
                      </div>

                      <div className="ml-auto">
                        <button
                          onClick={handleCheck}
                          disabled={isLoading}
                          className={`
                            flex items-center gap-3 px-8 py-3 rounded-xl font-bold transition-all shadow-lg
                            ${isLoading
                              ? 'bg-slate-100 text-slate-400 cursor-not-allowed' 
                              : 'bg-blue-600 text-white hover:bg-blue-700 shadow-blue-200'}
                          `}
                        >
                          {isLoading ? (
                            <RefreshCcw className="w-5 h-5 animate-spin" />
                          ) : (
                            <>Analyze Symptoms <Send className="w-4 h-4" /></>
                          )}
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {response && (
                <div ref={resultsRef} className="space-y-8">
                  {/* Triage Dashboard Result */}
                  <div className="bg-white border border-slate-200 rounded-3xl shadow-2xl overflow-hidden">
                    <div className={`
                      px-8 py-5 flex justify-between items-center text-white
                      ${triageLevel === 'Red' ? 'bg-[#E54D3D]' : triageLevel === 'Yellow' ? 'bg-amber-500' : 'bg-emerald-600'}
                    `}>
                      <div className="flex items-center gap-4">
                        {triageLevel === 'Red' ? <AlertTriangle className="w-6 h-6 animate-pulse" /> : triageLevel === 'Yellow' ? <HeartPulse className="w-6 h-6" /> : <ShieldCheck className="w-6 h-6" />}
                        <h3 className="font-black text-lg sm:text-xl tracking-tight uppercase">
                          Triage: {triageLevel === 'Red' ? 'Immediate Emergency' : triageLevel === 'Yellow' ? 'Action Required' : 'Self-Care'}
                        </h3>
                      </div>
                      <div className="flex items-center gap-3">
                        <button
                          onClick={toggleSpeech}
                          className="p-2 bg-white/20 rounded-full hover:bg-white/30 transition-all text-white border border-white/20"
                          title={isSpeaking ? 'Stop Reading' : 'Speak Analysis'}
                        >
                          {isSpeaking ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
                        </button>
                        {caseId && <span className="bg-white/20 text-white text-[11px] font-bold px-4 py-2 rounded-full border border-white/30 uppercase tracking-widest">{caseId}</span>}
                      </div>
                    </div>

                    <div className="p-8 grid grid-cols-1 md:grid-cols-2 gap-10">
                      <section className="space-y-8">
                        <div>
                          <h4 className="text-[11px] font-black text-slate-400 uppercase tracking-[0.2em] mb-6 flex items-center gap-3">
                            <div className="w-2 h-2 bg-blue-500 rounded-full" />
                            Symptom Analysis
                          </h4>
                          <div className="text-slate-700 text-base leading-relaxed space-y-4 markdown-body">
                            <Markdown>
                              {response.split(/### ANALYSIS|### TRIAGE|### ACTIONABLE ADVICE|### PREVENTION/i)[1]?.trim() || response.split('\n').slice(0, 3).join('\n')}
                            </Markdown>
                          </div>
                        </div>
                        
                        <div className="p-6 bg-cyan-50 border border-cyan-100 rounded-2xl flex gap-4 shadow-sm">
                          <Lightbulb className="w-8 h-8 text-cyan-500 shrink-0 mt-1" />
                          <div className="space-y-1">
                            <h5 className="text-[11px] font-black text-cyan-600 uppercase tracking-widest">Prevention Tip</h5>
                            <div className="text-sm text-cyan-900 leading-normal font-semibold markdown-body">
                              <Markdown>
                                {response.split(/### PREVENTION/i)[1]?.trim() || response.split('\n').find(l => l.toLowerCase().includes('prevention'))?.replace(/.*prevention:?/i, '').trim() || "Stay hydrated and use treated mosquito nets daily."}
                              </Markdown>
                            </div>
                          </div>
                        </div>
                      </section>

                      <section className="space-y-8">
                        <h4 className="text-[11px] font-black text-slate-400 uppercase tracking-[0.2em] mb-6 flex items-center gap-3">
                          <div className="w-2 h-2 bg-emerald-500 rounded-full" />
                          Recommended Steps
                        </h4>
                        <div className="space-y-4 markdown-body">
                          <Markdown>
                            {response.split(/### ACTIONABLE ADVICE/i)[1]?.split(/### PREVENTION/i)[0]?.trim() || ""}
                          </Markdown>
                        </div>
                      </section>
                    </div>

                    <footer className="bg-slate-50 border-t border-slate-100 p-6 px-10">
                      <p className="text-[11px] text-slate-400 text-center font-bold uppercase tracking-[0.15em] opacity-80 leading-loose italic">
                        ⚠️ Important: This is an AI simulation. Seek professional medical consultation immediately.
                      </p>
                    </footer>
                  </div>
                </div>
              )}
            </motion.div>
          )}

          {currentView === 'clinics' && (
            <motion.div
              key="clinics"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              className="space-y-8 pb-20"
            >
              <div className="text-center space-y-4 mb-12">
                <div className="w-20 h-20 bg-blue-100 text-blue-600 rounded-[2rem] flex items-center justify-center mx-auto mb-6 shadow-lg shadow-blue-100">
                  <MapPin className="w-10 h-10" />
                </div>
                <h2 className="text-4xl font-black text-blue-900 tracking-tight">Nearby Health Facilities</h2>
                <p className="text-blue-500/70 font-medium max-w-lg mx-auto text-lg leading-relaxed">
                  Find the closest hospitals and clinics for professional medical care in your area.
                </p>
                {!userLocation && (
                  <div className="pt-4 flex justify-center">
                    <button 
                      onClick={requestLocation}
                      disabled={isLocating}
                      className="inline-flex items-center gap-3 bg-blue-600 text-white px-8 py-4 rounded-[1.5rem] font-black text-xs uppercase tracking-widest shadow-xl shadow-blue-200 transition-all hover:bg-blue-700 disabled:opacity-50 active:scale-95"
                    >
                      {isLocating ? <RefreshCcw className="w-5 h-5 animate-spin" /> : <MapPin className="w-5 h-5" />}
                      {isLocating ? 'Locating...' : 'Find Near Me'}
                    </button>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {sortedHospitals.map((hospital, idx) => (
                  <motion.div 
                    key={idx}
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: idx * 0.1 }}
                    className="bg-white p-8 rounded-[3rem] border-2 border-blue-50 shadow-sm hover:shadow-2xl transition-all group relative overflow-hidden"
                  >
                    <div className="flex justify-between items-start mb-6">
                      <div className="w-14 h-14 bg-blue-50 text-blue-600 rounded-2xl flex items-center justify-center group-hover:bg-blue-600 group-hover:text-white transition-all shadow-inner">
                        <MapPin className="w-7 h-7" />
                      </div>
                      <span className={`px-4 py-1.5 rounded-full text-[10px] font-black uppercase tracking-widest ${hospital.type === 'Public' ? 'bg-blue-100 text-blue-600' : 'bg-blue-50 text-blue-600'}`}>
                        {hospital.type}
                      </span>
                    </div>
                    <div className="space-y-3 mb-8">
                      <h3 className="text-2xl font-black text-blue-900 leading-tight group-hover:text-blue-600 transition-colors uppercase tracking-tight">{hospital.name}</h3>
                      <p className="text-base text-blue-500/70 font-bold flex items-center gap-2">
                        <Navigation className="w-4 h-4" />
                        {hospital.address}
                      </p>
                    </div>
                    <div className="flex items-center justify-between mt-auto pt-6 border-t border-blue-50">
                      <a href={`tel:${hospital.phone.replace(/\s+/g, '')}`} className="flex items-center gap-3 text-blue-900 font-black text-xs uppercase tracking-widest hover:text-blue-600 transition-all border-b-2 border-transparent hover:border-blue-600">
                        <Phone className="w-4 h-4" />
                        {hospital.phone}
                      </a>
                      {userLocation && (
                        <div className="text-right">
                          <p className="text-[10px] font-black text-blue-300 tracking-widest uppercase mb-0.5">Distance</p>
                          <p className="text-xl font-black text-blue-600">{calculateDistance(userLocation.lat, userLocation.lng, hospital.lat, hospital.lng)} km</p>
                        </div>
                      )}
                    </div>
                  </motion.div>
                ))}
              </div>
              
              <div className="bg-white p-10 rounded-[3rem] border-2 border-blue-50 shadow-sm mt-16 text-center max-w-2xl mx-auto space-y-4">
                <Info className="w-12 h-12 text-blue-200 mx-auto" />
                <h4 className="text-xl font-black text-blue-900 uppercase tracking-tight">Expert Advisory</h4>
                <p className="text-base text-blue-700/70 leading-relaxed font-bold">
                  Distances are approximate straight-line measurements. Always verify with local traffic conditions. For immediate life-threatening situations, dial the emergency hotline below.
                </p>
              </div>
            </motion.div>
          )}

          {currentView === 'emergencies' && (
            <motion.div
              key="emergencies"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="space-y-12 pb-24"
            >
              <div className="text-center space-y-6">
                <div className="w-24 h-24 bg-red-100 text-red-600 rounded-[2.5rem] flex items-center justify-center mx-auto mb-6 shadow-xl shadow-red-100 animate-bounce">
                  <AlertTriangle className="w-12 h-12" />
                </div>
                <h2 className="text-5xl font-black text-red-600 uppercase tracking-tighter">Emergency Hub</h2>
                <p className="text-blue-900/60 font-bold text-xl max-w-md mx-auto">Immediate help is just a call away. Save these numbers now.</p>
              </div>

              <div className="grid gap-8 max-w-3xl mx-auto">
                <a 
                  href="tel:999"
                  className="bg-white p-12 rounded-[4rem] border-4 border-red-50 shadow-2xl shadow-red-200/50 flex flex-col items-center gap-6 hover:scale-[1.03] transition-all active:scale-95 group"
                >
                  <p className="text-xs font-black text-red-400 uppercase tracking-[0.3em]">National Emergency Dispatch</p>
                  <div className="flex items-center gap-6">
                    <Phone className="w-12 h-12 text-red-600 group-hover:rotate-12 transition-transform" />
                    <p className="text-7xl md:text-8xl font-black text-slate-800 tracking-tighter">999</p>
                  </div>
                  <p className="text-red-500 font-black text-sm px-6 py-2 bg-red-50 rounded-full">Call Now for Police or Ambulance</p>
                </a>

                <div className="bg-white p-10 rounded-[3.5rem] border-2 border-blue-50 shadow-sm space-y-8">
                  <div className="flex items-center gap-4 px-2">
                    <Info className="w-6 h-6 text-blue-400" />
                    <h4 className="text-xl font-black text-blue-900 uppercase tracking-tight">Regional Safety Protocols</h4>
                  </div>
                  <div className="grid md:grid-cols-2 gap-6 text-left">
                    <div className="p-6 bg-blue-50/50 rounded-3xl border border-blue-100/50 space-y-2">
                      <p className="font-black text-blue-900 uppercase tracking-wide text-sm">Severe Bleeding</p>
                      <p className="text-base text-blue-700/70 font-bold leading-relaxed">Apply steady, direct pressure with a clean cloth. Do not remove the cloth if it soaks through; add more layers.</p>
                    </div>
                    <div className="p-6 bg-blue-50/50 rounded-3xl border border-blue-100/50 space-y-2">
                      <p className="font-black text-blue-900 uppercase tracking-wide text-sm">Difficulty Breathing</p>
                      <p className="text-base text-blue-700/70 font-bold leading-relaxed">Help the person sit upright and lean slightly forward. Stay calm and loosen restrictive clothing.</p>
                    </div>
                  </div>
                </div>
              </div>
            </motion.div>
          )}
          {currentView === 'insights' && (
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              className="space-y-8 pb-20"
            >
              <div className="text-center space-y-4 mb-12">
                <div className="w-20 h-20 bg-blue-100 text-blue-600 rounded-[2.5rem] flex items-center justify-center mx-auto mb-6 shadow-lg shadow-blue-100">
                  <Globe className="w-10 h-10" />
                </div>
                <h2 className="text-4xl font-black text-blue-900 tracking-tight">Regional Health Insights</h2>
                <p className="text-blue-500/70 font-medium max-w-lg mx-auto text-lg text-center">Real-time tracking of health trends, disease risks, and epidemic warnings across East Africa.</p>
              </div>

              <div className="grid gap-6">
                {healthInsights.map((insight, i) => (
                  <motion.div
                    key={insight.id || i}
                    initial={{ opacity: 0, x: -20 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ delay: i * 0.1 }}
                    className="bg-white p-10 rounded-[3rem] border-2 border-blue-50 shadow-sm hover:shadow-2xl transition-all flex flex-col md:flex-row gap-10 items-start md:items-center relative overflow-hidden group"
                  >
                    <div className={`absolute top-0 left-0 w-2 h-full ${insight.severity === 'High' ? 'bg-red-500' : insight.severity === 'Medium' ? 'bg-amber-500' : 'bg-blue-500'}`} />
                    
                    <div className="flex-shrink-0">
                      <div className={`w-20 h-20 rounded-[1.8rem] flex items-center justify-center shadow-lg transition-transform group-hover:scale-110 ${insight.type === 'epidemic_sign' ? 'bg-red-50 text-red-500 shadow-red-50' : insight.type === 'disease_risk' ? 'bg-amber-50 text-amber-500 shadow-amber-50' : 'bg-blue-50 text-blue-500 shadow-blue-50'}`}>
                        {insight.type === 'epidemic_sign' ? <AlertTriangle className="w-10 h-10" /> : insight.type === 'disease_risk' ? <ShieldCheck className="w-10 h-10" /> : <RefreshCcw className="w-10 h-10" />}
                      </div>
                    </div>

                    <div className="flex-1 space-y-3">
                       <div className="flex items-center gap-3">
                         <span className="text-[10px] font-black uppercase tracking-widest px-3 py-1 bg-blue-50 text-blue-600 rounded-full border border-blue-100">{insight.region}</span>
                         <span className={`text-[10px] font-black uppercase tracking-widest px-3 py-1 rounded-full ${insight.severity === 'High' ? 'bg-red-100 text-red-600' : 'bg-amber-100 text-amber-600'}`}>Severity: {insight.severity}</span>
                       </div>
                       <h3 className="text-3xl font-black text-blue-900">{insight.title}</h3>
                       <p className="text-blue-700/70 leading-relaxed font-bold text-lg">{insight.description}</p>
                    </div>

                    <div className="text-right flex-shrink-0">
                      <div className="text-[10px] font-black text-blue-300 uppercase tracking-widest mb-1.5">Last Update</div>
                      <div className="text-sm font-bold text-blue-400">
                        {insight.updatedAt?.toDate ? insight.updatedAt.toDate().toLocaleDateString() : 'Active Today'}
                      </div>
                    </div>
                  </motion.div>
                ))}
              </div>

              {!user && (
                <div className="bg-blue-600 p-12 rounded-[4rem] text-center space-y-6 shadow-2xl shadow-blue-200">
                  <HeartPulse className="w-16 h-16 text-white/50 mx-auto" />
                  <div className="space-y-2">
                    <h3 className="text-3xl font-black text-white">Unlock Personal Insights</h3>
                    <p className="text-blue-100 font-medium max-w-md mx-auto text-lg leading-relaxed">Sign in to track your personal health history and receive relevant alerts based on your region and previous assessments.</p>
                  </div>
                  <button 
                    onClick={() => signInWithGoogle()}
                    className="bg-white text-blue-600 px-10 py-5 rounded-[2rem] font-black text-xs uppercase tracking-widest shadow-xl shadow-blue-800 transition-all hover:scale-105 active:scale-95"
                  >
                    Connect with Google
                  </button>
                </div>
              )}
            </motion.div>
          )}

          {currentView === 'covid' && (
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              className="space-y-8 pb-20"
            >
              <div className="text-center space-y-4 mb-12">
                <div className="w-20 h-20 bg-blue-100 text-blue-600 rounded-[2.5rem] flex items-center justify-center mx-auto mb-6 shadow-lg shadow-blue-100">
                  <ShieldCheck className="w-10 h-10" />
                </div>
                <h2 className="text-4xl font-black text-blue-900 tracking-tight">COVID-19 Information Center</h2>
                <p className="text-blue-500/70 font-medium max-w-lg mx-auto text-lg">Latest guidelines and safety protocols from WHO and the Ministry of Health.</p>
              </div>

              <div className="grid md:grid-cols-2 gap-8">
                <div className="bg-white p-10 rounded-[3.5rem] border-2 border-blue-50 shadow-sm space-y-8 hover:shadow-xl transition-all">
                  <div className="flex items-center gap-5">
                    <div className="w-14 h-14 bg-red-50 text-red-500 rounded-2xl flex items-center justify-center">
                      <AlertTriangle className="w-7 h-7" />
                    </div>
                    <h3 className="text-2xl font-black text-blue-900">Common Symptoms</h3>
                  </div>
                  <ul className="space-y-4">
                    {['Fever and dry cough', 'Fatigue and tiredness', 'Loss of taste or smell', 'Sore throat', 'Difficulty breathing (Seek immediate help)'].map((s, i) => (
                      <li key={i} className="flex items-center gap-4 text-blue-900/70 font-bold text-lg">
                        <div className="w-2 h-2 bg-red-400 rounded-full" />
                        {s}
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="bg-white p-10 rounded-[3.5rem] border-2 border-blue-50 shadow-sm space-y-8 hover:shadow-xl transition-all">
                  <div className="flex items-center gap-5">
                    <div className="w-14 h-14 bg-blue-50 text-blue-600 rounded-2xl flex items-center justify-center">
                      <ShieldCheck className="w-7 h-7" />
                    </div>
                    <h3 className="text-2xl font-black text-blue-900">Prevention Measures</h3>
                  </div>
                  <ul className="space-y-4">
                    {['Get vaccinated when available', 'Wear a mask in crowded spaces', 'Maintain 1m physical distance', 'Wash hands with soap or use sanitizer', 'Cover your mouth when coughing'].map((s, i) => (
                      <li key={i} className="flex items-center gap-4 text-blue-900/70 font-bold text-lg">
                        <div className="w-2 h-2 bg-blue-400 rounded-full" />
                        {s}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              <div className="bg-blue-600 p-12 rounded-[4rem] text-white space-y-6 shadow-2xl shadow-blue-200">
                <h3 className="text-3xl font-black">Latest Guidelines (WHO)</h3>
                <div className="prose prose-invert max-w-none font-bold text-blue-50 text-lg leading-relaxed">
                  <p>Check your local Ministry of Health website for regional directives and vaccine availability. If you test positive, self-isolate for at least 5 days and monitor your oxygen levels. Seek medical attention immediately if you experience severe chest pain or confusion.</p>
                </div>
                <div className="flex flex-wrap gap-4 pt-6">
                  <a href="https://www.who.int/emergencies/diseases/novel-coronavirus-2019" target="_blank" rel="noopener noreferrer" className="bg-white/20 hover:bg-white/30 text-white px-8 py-4 rounded-[1.5rem] text-[10px] font-black uppercase tracking-widest transition-all flex items-center gap-3">
                    WHO Guidelines <ExternalLink className="w-4 h-4" />
                  </a>
                  <a href="https://www.health.go.ug/covid-19/" target="_blank" rel="noopener noreferrer" className="bg-white/20 hover:bg-white/30 text-white px-8 py-4 rounded-[1.5rem] text-[10px] font-black uppercase tracking-widest transition-all flex items-center gap-3">
                    Uganda MoH <ExternalLink className="w-4 h-4" />
                  </a>
                </div>
              </div>
            </motion.div>
          )}

          {currentView === 'about' && (
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              className="max-w-3xl mx-auto space-y-12 pb-20 px-4"
            >
              <div className="text-center space-y-6">
                <div className="w-20 h-20 bg-blue-100 text-blue-600 rounded-[2rem] flex items-center justify-center mx-auto shadow-inner">
                  <HeartPulse className="w-10 h-10" />
                </div>
                <h2 className="text-4xl font-black text-slate-900 tracking-tight">Mission SaniAI</h2>
                <p className="text-xl text-slate-500 font-medium leading-relaxed">
                  Empowering communities with instant, intelligent health guidance when it matters most.
                </p>
              </div>
              
              <div className="grid md:grid-cols-2 gap-8">
                <div className="bg-white p-8 rounded-[3rem] border border-slate-100 shadow-sm">
                  <h3 className="text-2xl font-black text-slate-800 mb-4">Our Purpose</h3>
                  <p className="text-slate-600 leading-relaxed font-medium">
                    SaniAI was built to bridge the gap between initial symptoms and professional medical care. We focus on regional health challenges like Malaria, Cholera, and Maternal safety.
                  </p>
                </div>
                <div className="bg-white p-8 rounded-[3rem] border border-slate-100 shadow-sm">
                  <h3 className="text-2xl font-black text-slate-800 mb-4">How it Works</h3>
                  <p className="text-slate-600 leading-relaxed font-medium">
                    By combining advanced AI with local health expertise, we provide culturally relevant advice in multiple languages, making health information accessible to everyone.
                  </p>
                </div>
              </div>
            </motion.div>
          )}

          {currentView === 'privacy' && (
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              className="max-w-2xl mx-auto space-y-8 pb-20 px-4"
            >
              <h2 className="text-3xl font-black text-slate-900">Privacy & Data Security</h2>
              <div className="prose prose-slate max-w-none space-y-6 text-slate-600 font-medium">
                <p>Your health data is sensitive and we treat it with the highest level of respect. SaniAI does not store personal health assessments indefinitely on public servers.</p>
                <div className="bg-white p-8 rounded-[2rem] border border-slate-100 shadow-inner space-y-4">
                  <h4 className="font-bold text-slate-800">1. Data Processing</h4>
                  <p>Assessments are processed in real-time using secure cloud computing. We do not link symptom analysis to your identity without your permission.</p>
                  <h4 className="font-bold text-slate-800">2. Geolocation</h4>
                  <p>Location data is used only to find nearby clinics. We do not track your movements or share your coordinates with third parties.</p>
                </div>
              </div>
            </motion.div>
          )}

          {currentView === 'terms' && (
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              className="max-w-2xl mx-auto space-y-8 pb-20 px-4"
            >
              <h2 className="text-3xl font-black text-slate-900">Terms of Use & Safety FAQ</h2>
              <div className="space-y-6">
                {[
                  { q: "Is SaniAI a doctor?", a: "No. SaniAI is an AI-powered triage assistant. It helps you understand your symptoms but cannot replace a professional medical consultation." },
                  { q: "Should I wait for AI advice in an emergency?", a: "NO. If you are experiencing severe pain, heavy bleeding, or difficulty breathing, call 999 immediately." },
                  { q: "Can I use this for prescription medicine?", a: "SaniAI will never give specific dosages. Always consult a licensed pharmacist or doctor before taking medication." }
                ].map((item, i) => (
                  <div key={i} className="bg-white p-6 rounded-[2rem] border border-slate-100">
                    <h4 className="font-black text-blue-600 mb-2">Q: {item.q}</h4>
                    <p className="text-slate-600 font-medium">{item.a}</p>
                  </div>
                ))}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <footer className="bg-[#F8FAFC] border-t border-slate-100 py-16 px-4 mt-12">
        <div className="max-w-4xl mx-auto text-center space-y-12">
          <div className="flex flex-wrap justify-center gap-x-12 gap-y-6">
            <button 
              onClick={() => navigateTo('about')}
              className={`text-[10px] font-black uppercase tracking-widest transition-colors ${currentView === 'about' ? 'text-blue-600' : 'text-slate-400 hover:text-slate-900'}`}
            >
              About SaniAI
            </button>
            <button 
               onClick={() => navigateTo('terms')}
               className={`text-[10px] font-black uppercase tracking-widest transition-colors ${currentView === 'terms' ? 'text-blue-600' : 'text-slate-400 hover:text-slate-900'}`}
            >
              Safety FAQ
            </button>
            <button 
               onClick={() => navigateTo('privacy')}
               className={`text-[10px] font-black uppercase tracking-widest transition-colors ${currentView === 'privacy' ? 'text-blue-600' : 'text-slate-400 hover:text-slate-900'}`}
            >
              Privacy Policy
            </button>
          </div>
          
          <div className="flex flex-col items-center gap-4">
             <div className="w-10 h-10 bg-white rounded-xl flex items-center justify-center border border-slate-100 shadow-sm">
               <Stethoscope className="w-5 h-5 text-blue-600" />
             </div>
             <div className="text-slate-300 font-mono text-[9px] uppercase tracking-widest">SaniAI Regional Health Node • v2.4.0</div>
             <div className="flex items-center gap-3 bg-emerald-50 px-4 py-1.5 rounded-full border border-emerald-100">
                <div className="w-1.5 h-1.5 bg-emerald-500 rounded-full animate-pulse" />
                <span className="text-[10px] font-black text-emerald-600 uppercase tracking-widest">Systems Active</span>
             </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
