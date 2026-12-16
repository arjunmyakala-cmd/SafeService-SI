import test from 'node:test';
import assert from 'node:assert/strict';
import { schoolDetails, filterSchools } from '../public/schools.js';

test('school levels and grades come from official classifications', () => {
  assert.deepEqual(schoolDetails({ school_level: 'Middle', gslo: '06', gshi: '08' }), { schoolLevel: 'middle', schoolLevelLabel: 'Middle school', grades: 'Grades 6–8' });
  assert.equal(schoolDetails({ school_level: 'High', gslo: '09', gshi: '12' }).grades, 'Grades 9–12');
  assert.equal(schoolDetails({ school_level: 'Elementary', gslo: 'PK', gshi: 'KG' }).grades, 'Grades Pre-K–K');
});
test('unknown school levels are not inferred from names or treated as Other', () => {
  assert.equal(schoolDetails({ sch_name: 'High School', gslo: '09', gshi: '12' }).schoolLevel, 'unknown');
  assert.equal(schoolDetails({ school_level: 'Other', gslo: 'KG', gshi: '12' }).schoolLevel, 'other');
  assert.equal(schoolDetails({ school_level: 'Not Reported', gslo: '-9', gshi: '-9' }).grades, 'Grades not listed');
});
test('school filters select Middle, High, Other, Elementary and missing levels separately', () => {
  const items = ['middle', 'high', 'other', 'elementary', 'unknown'].map((schoolLevel, index) => ({ id: index, type: 'school', schoolLevel }));
  items.push({ id: 99, type: 'hospital' });
  assert.equal(filterSchools(items).length, 5);
  for (const level of ['middle', 'high', 'other', 'elementary', 'unknown']) assert.deepEqual(filterSchools(items, level).map(p => p.schoolLevel), [level]);
  assert.deepEqual(filterSchools([], 'middle'), []);
});
