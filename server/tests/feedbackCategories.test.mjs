import test from 'node:test';
import assert from 'node:assert/strict';
import {validateFeedbackCategories,readFeedbackCategories} from '../services/feedbackCategories.ts';
test('multi-category feedback preserves selections and rejects unknown or empty categories',()=>{
  assert.deepEqual(validateFeedbackCategories(['Payments','UI/Navigation','Payments']),['Payments','UI/Navigation']);
  for(const value of [[],['Unknown'],[{}],'Payments',null])assert.throws(()=>validateFeedbackCategories(value),/Invalid feedback categories/);
});
test('feedback reads both new JSON selections and original single-category records',()=>{
  assert.deepEqual(readFeedbackCategories('["Payments","App Speed"]','Other'),['Payments','App Speed']);
  assert.deepEqual(readFeedbackCategories(null,'Booking Experience'),['Booking Experience']);
});
