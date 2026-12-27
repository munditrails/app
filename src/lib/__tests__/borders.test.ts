import { describe, it, expect } from 'vitest';
import { bordersFor, countriesAlongFrom, parseRule, flag, type VisaFile, type DrivingFile } from '../borders';
import fs from 'fs';
import path from 'path';

describe('parseRule', () => {
  it('reads the codes', () => {
    expect(parseRule('f90')).toEqual({ kind: 'free', days: 90 });
    expect(parseRule('f')).toEqual({ kind: 'free' });
    expect(parseRule('e30')).toEqual({ kind: 'evisa', days: 30 });
    expect(parseRule('v')).toEqual({ kind: 'visa' });
    expect(parseRule('x')).toEqual({ kind: 'no' });
    expect(parseRule(undefined)).toBeNull();
    expect(parseRule('?')).toBeNull();
  });
});

describe('countriesAlongFrom', () => {
  it('lists each country once, in order, with the km where it starts', () => {
    // Along the equator: 1° is about 111 km.
    const pts: [number, number][] = [[0, 0], [0, 1], [0, 2], [0, 3], [0, 4]];
    const code = (p: [number, number]) => (p[1] < 2 ? 'AA' : p[1] < 3 ? null : p[1] < 4 ? 'BB' : 'AA');
    const out = countriesAlongFrom(pts, code);
    expect(out.map(c => c.code)).toEqual(['AA', 'BB']);
    expect(out[1].km).toBeGreaterThan(330);
    expect(out[1].km).toBeLessThan(340);
  });
});

const visas: VisaFile = { passport: 'PT', updated: '2026-12-23', to: { ES: 'f', MA: 'f90', MR: 'e90', SN: 'f90', TR: 'f90', IR: 'v', IN: 'e30', GB: 't' } };
const ukVisitor: VisaFile = { passport: 'BR', updated: '2026-12-23', to: { PT: 'f90', ES: 'f90', FR: 'f90', MA: 'f90' } };
const driving: DrivingFile = {
  updated: '', source: '', countries: {
    MA: { name: 'Morocco', url: 'u', idp: '1968', greenCard: 'You must get a green card', carnet: '', temporaryImport: '', passport: 'at least 3 months', ukLicence: '', updated: '' },
    EG: { name: 'Egypt', url: 'u', idp: '1949', greenCard: '', carnet: 'carnet de passage', temporaryImport: '', passport: 'at least 6 months', ukLicence: '', updated: '' },
    MR: { name: 'Mauritania', url: 'u', idp: null, greenCard: '', carnet: '', temporaryImport: '', passport: 'at least 6 months', ukLicence: '', updated: '' },
  },
};
const c = (code: string, km = 0) => ({ code, at: [0, 0] as [number, number], km });

describe('bordersFor', () => {
  it('Portuguese passport to Senegal by car: e-visa for Mauritania, no visa question at home or in Spain', () => {
    const b = bordersFor([c('PT'), c('ES', 300), c('MA', 900), c('MR', 2500), c('SN', 4000)], 'PT', visas, driving, true);
    expect(b.crossings).toBe(4);
    expect(b.rows[0].home).toBe(true);
    expect(b.rows[1].freeMovement).toBe(true);
    expect(b.rows.find(r => r.code === 'MR')!.apply).toBe(true);
    const ids = b.checklist.map(i => i.id);
    expect(ids).toContain('evisa');
    expect(ids).not.toContain('schengen');
    expect(b.checklist.find(i => i.id === 'evisa')).toMatchObject({ countries: ['MR'] });
    expect(b.checklist.find(i => i.id === 'idp')).toMatchObject({ versions: ['1968'], countries: ['MA'] });
    expect(b.checklist.find(i => i.id === 'green-card')).toMatchObject({ countries: ['MA'] });
    expect(b.checklist.find(i => i.id === 'insurance-local')).toMatchObject({ countries: ['MR', 'SN'] });
    expect(b.checklist.find(i => i.id === 'passport-validity')).toMatchObject({ countries: ['MA', 'MR'] });
    expect(ids).toContain('vehicle-docs');
  });

  it('a visitor from outside the EU gets the shared Schengen allowance', () => {
    const b = bordersFor([c('PT'), c('ES'), c('FR'), c('MA')], 'BR', ukVisitor, null, false);
    expect(b.checklist.find(i => i.id === 'schengen')).toMatchObject({ days: 90, countries: ['PT', 'ES', 'FR'] });
    expect(b.checklist.map(i => i.id)).not.toContain('vehicle-docs');
  });

  it('carnet where the advice names one', () => {
    const b = bordersFor([c('PT'), c('EG')], 'PT', visas, driving, true);
    expect(b.checklist.find(i => i.id === 'carnet')).toMatchObject({ countries: ['EG'] });
  });

  it('no passport chosen: countries only, no visa rows', () => {
    const b = bordersFor([c('PT'), c('ES')], null, null, null, false);
    expect(b.rows.every(r => r.visa === null && !r.apply)).toBe(true);
    expect(b.checklist).toEqual([]);
  });

  it('a trip inside one country has no borders', () => {
    const b = bordersFor([c('PT')], 'PT', visas, driving, true);
    expect(b.crossings).toBe(0);
    expect(b.checklist).toEqual([]);
  });
});

describe('data files', () => {
  it('has visa files that parse, and the driving file', () => {
    const dir = path.resolve(__dirname, '../../../public/borders');
    const pt = JSON.parse(fs.readFileSync(path.join(dir, 'visa/PT.json'), 'utf8')) as VisaFile;
    expect(Object.keys(pt.to).length).toBeGreaterThan(150);
    expect(Object.values(pt.to).every(v => parseRule(v))).toBe(true);
    const d = JSON.parse(fs.readFileSync(path.join(dir, 'driving.json'), 'utf8')) as DrivingFile;
    expect(Object.keys(d.countries).length).toBeGreaterThan(150);
  });
});

it('flag', () => { expect(flag('PT')).toBe('🇵🇹'); expect(flag('x')).toBe(''); });
