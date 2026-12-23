import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {PatientProfileFullscreenView} from '../../frontend/src/components/views/PatientProfileFullscreenView.tsx';
import {closeProcedures} from '../services/procedureItems.ts';

const render=patientVitals=>renderToStaticMarkup(React.createElement(PatientProfileFullscreenView,{activeSection:'vitals',patientVitals}));
test('history renders one chart point and one list row for successive saves of a visit',()=>{
  const html=render([{id:'latest',bookingId:'A',heartRate:81,recordedAt:'2026-12-21T10:00:00Z'},
    {id:'old',bookingId:'A',heartRate:72,recordedAt:'2026-12-21T09:00:00Z'}]);
  assert.match(html,/Latest Visit Vitals.*81.*Vitals Trend/s);
  assert.equal(html.match(/Visit #A/g)?.length,1);
  assert.equal(html.match(/<circle /g)?.length,1);
  assert.doesNotMatch(html,/HR 72 bpm/);
});
test('standalone and note-only records stay in history without displacing latest measurements',()=>{
  assert.match(render([]),/No visit vitals recorded yet/);
  const html=render([{id:'a',heartRate:100},{id:'b',bookingId:'B',notes:'review'},{id:'c',bookingId:'C',heartRate:75}]);
  assert.match(html.split('Vitals Trend')[0],/Latest Visit Vitals.*>75<.*bpm/s);
  assert.match(html,/HR 100 bpm/);
});
test('closure preserves explicit provider decisions and identifies automatic closure',()=>{
  assert.deepEqual(closeProcedures([{status:'Completed'},{status:'skipped'},{status:'In Progress'}]),
    [{status:'Completed'},{status:'skipped'},{status:'completed',completionSource:'visit_closure'}]);
});
