// Use NCES classifications, never guesses from a school's name.
export function schoolDetails(attributes = {}) {
  const raw = String(attributes.school_level || '').trim().toLowerCase();
  const levels = {
    elementary: ['elementary', 'Elementary school'],
    middle: ['middle', 'Middle school'],
    high: ['high', 'High school'],
    other: ['other', 'Other school'],
    prekindergarten: ['other', 'Prekindergarten school']
  };
  const [schoolLevel, schoolLevelLabel] = levels[raw] || ['unknown', 'Level not listed'];
  const grade = value => {
    const code = String(value ?? '').trim().toUpperCase();
    if (/^(0?[1-9]|1[0-3])$/.test(code)) return String(Number(code));
    return { PK: 'Pre-K', KG: 'K', UG: 'Ungraded', AE: 'Adult education' }[code] || '';
  };
  const low = grade(attributes.gslo), high = grade(attributes.gshi);
  const grades = low && high ? low === high ? `Grade ${low}` : `Grades ${low}–${high}` : 'Grades not listed';
  return { schoolLevel, schoolLevelLabel, grades };
}

export function filterSchools(items, level = 'all') {
  return items.filter(item => item.type === 'school' && (level === 'all' || (item.schoolLevel || 'unknown') === level));
}
