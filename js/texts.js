// Mantra texts in several scripts (display only; the app UI is in English).
export const SCRIPTS = {
  roman: {
    name: 'English (IAST)',
    mm: ['Hare Kṛṣṇa Hare Kṛṣṇa', 'Kṛṣṇa Kṛṣṇa Hare Hare', 'Hare Rāma Hare Rāma', 'Rāma Rāma Hare Hare'],
    pt: ['jaya śrī-kṛṣṇa-caitanya prabhu-nityānanda', 'śrī-advaita gadādhara śrīvāsādi-gaura-bhakta-vṛnda'],
  },
  devanagari: {
    name: 'हिन्दी / संस्कृत',
    mm: ['हरे कृष्ण हरे कृष्ण', 'कृष्ण कृष्ण हरे हरे', 'हरे राम हरे राम', 'राम राम हरे हरे'],
    pt: ['जय श्रीकृष्ण-चैतन्य प्रभु-नित्यानन्द', 'श्री-अद्वैत गदाधर श्रीवासादि-गौर-भक्त-वृन्द'],
  },
  tamil: {
    name: 'தமிழ்',
    mm: ['ஹரே க்ருஷ்ண ஹரே க்ருஷ்ண', 'க்ருஷ்ண க்ருஷ்ண ஹரே ஹரே', 'ஹரே ராம ஹரே ராம', 'ராம ராம ஹரே ஹரே'],
    pt: ['ஜய ஸ்ரீ-க்ருஷ்ண-சைதன்ய ப்ரபு-நித்யானந்த', 'ஸ்ரீ-அத்வைத கதாதர ஸ்ரீவாஸாதி-கௌர-பக்த-வ்ருந்த'],
  },
  telugu: {
    name: 'తెలుగు',
    mm: ['హరే కృష్ణ హరే కృష్ణ', 'కృష్ణ కృష్ణ హరే హరే', 'హరే రామ హరే రామ', 'రామ రామ హరే హరే'],
    pt: ['జయ శ్రీకృష్ణ చైతన్య ప్రభు నిత్యానంద', 'శ్రీ అద్వైత గదాధర శ్రీవాసాది గౌర భక్త వృంద'],
  },
  kannada: {
    name: 'ಕನ್ನಡ',
    mm: ['ಹರೇ ಕೃಷ್ಣ ಹರೇ ಕೃಷ್ಣ', 'ಕೃಷ್ಣ ಕೃಷ್ಣ ಹರೇ ಹರೇ', 'ಹರೇ ರಾಮ ಹರೇ ರಾಮ', 'ರಾಮ ರಾಮ ಹರೇ ಹರೇ'],
    pt: ['ಜಯ ಶ್ರೀಕೃಷ್ಣ ಚೈತನ್ಯ ಪ್ರಭು ನಿತ್ಯಾನಂದ', 'ಶ್ರೀ ಅದ್ವೈತ ಗದಾಧರ ಶ್ರೀವಾಸಾದಿ ಗೌರ ಭಕ್ತ ವೃಂದ'],
  },
  bengali: {
    name: 'বাংলা',
    mm: ['হরে কৃষ্ণ হরে কৃষ্ণ', 'কৃষ্ণ কৃষ্ণ হরে হরে', 'হরে রাম হরে রাম', 'রাম রাম হরে হরে'],
    pt: ['জয় শ্রীকৃষ্ণচৈতন্য প্রভু নিত্যানন্দ', 'শ্রীঅদ্বৈত গদাধর শ্রীবাসাদি গৌরভক্তবৃন্দ'],
  },
};

export const LINE_NAMES = ['Line 1 · Hare Kṛṣṇa Hare Kṛṣṇa', 'Line 2 · Kṛṣṇa Kṛṣṇa Hare Hare', 'Line 3 · Hare Rāma Hare Rāma', 'Line 4 · Rāma Rāma Hare Hare'];

// Gentle words for a clarity score (never a scolding)
export function clarityWord(c) {
  if (c == null) return '—';
  if (c >= 85) return 'Very clear';
  if (c >= 70) return 'Clear';
  if (c >= 55) return 'Softer';
  return 'Faint';
}

// Śrīla Prabhupāda's picture, beside the heading of every page.
export const GURU = '<span class="guru" role="img" aria-label="Śrīla Prabhupāda"></span>';
