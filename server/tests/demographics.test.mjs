import test from 'node:test';
import assert from 'node:assert/strict';
import {dateOnly, ageFromDob, validatedDob, validatedAge, familyRelationship, relationshipGender, FAMILY_RELATIONSHIPS} from '../../shared/demographics.ts';
import {patientBookingScreen} from '../../frontend/src/navigation/patientBooking.ts';

test('DOB age observes birthdays, leap days and age zero', () => {
  const now = new Date(2026, 11, 23, 12);
  assert.equal(ageFromDob('2000-12-23', now), 26);
  assert.equal(ageFromDob('2000-12-24', now), 25);
  assert.equal(ageFromDob('2026-12-23', now), 0);
  assert.equal(ageFromDob('2000-02-29', new Date(2025, 1, 28, 12)), 24);
  assert.equal(ageFromDob('2000-02-29', new Date(2025, 2, 1, 12)), 25);
});
test('invalid or future DOBs are rejected rather than rolled forward', () => {
  for (const date of ['2026-02-30', '2025-02-29', '2026-13-01', '2026-12-24', '']) assert.equal(ageFromDob(date, new Date(2026, 11, 23, 12)), null);
  assert.throws(() => validatedDob('2999-01-01'), /Invalid date of birth/);
  assert.equal(validatedDob(''), null);
  assert.equal(validatedAge('0'), 0);
  assert.throws(() => validatedAge(-1), /Invalid age/);
});
test('family categories are limited to five and legacy relationships retain gender hints', () => {
  assert.deepEqual(FAMILY_RELATIONSHIPS, ['Father', 'Mother', 'Spouse', 'Child', 'Other']);
  for (const rel of ['Father', 'Son', 'Brother', 'Husband', 'Grandfather']) assert.equal(relationshipGender(rel), 'Male');
  for (const rel of ['Mother', 'Daughter', 'Sister', 'Wife', 'Grandmother']) assert.equal(relationshipGender(rel), 'Female');
  for (const rel of ['Other', 'Friend', 'Child', 'Spouse', 'Sibling']) assert.equal(relationshipGender(rel), null);
  assert.equal(familyRelationship('husband'), 'Spouse');
  assert.equal(familyRelationship('daughter'), 'Child');
  assert.equal(familyRelationship('brother'), 'Other');
});
test('Book Visit opens services without an active visit and preserves live visit stages', () => {
  assert.equal(patientBookingScreen(null), 1);
  for (const status of ['completed', 'cancelled']) assert.equal(patientBookingScreen({status}), 1);
  for (const status of ['requested', 'no_provider_available', 'assigning']) assert.equal(patientBookingScreen({status}), 3);
  for (const status of ['accepted', 'enroute', 'arrived']) assert.equal(patientBookingScreen({status}), 4);
  for (const status of ['in_progress', 'awaiting_completion_confirmation']) assert.equal(patientBookingScreen({status}), 5);
});

test('MySQL DATE serialization retains its calendar birthday in local time', () => {
  assert.equal(dateOnly(new Date(2000, 11, 24)), '2000-12-24');
  assert.equal(dateOnly('2000-12-24'), '2000-12-24');
  assert.equal(dateOnly(null), null);
  assert.throws(() => validatedAge(true), /Invalid age/);
});
