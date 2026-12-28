// The traveller's passport (for visa rules along a route), saved with the other settings on this device.
import React, { useMemo } from 'react';
import { useSettings } from '../lib/settings';
import { PASSPORTS } from '../lib/countryCodes';

export function regionName(code: string, language: string) {
  try { return new Intl.DisplayNames([language === 'en' ? 'en-GB' : language], { type: 'region' }).of(code) || code; } catch { return code; }
}

const PassportSelect: React.FC<{ className?: string; value?: string; onChange?: (code: string) => void }> = ({ className, value, onChange }) => {
  const { settings, update, t } = useSettings();
  const options = useMemo(() => PASSPORTS.map(code => ({ code, name: regionName(code, settings.language) }))
    .sort((a, b) => a.name.localeCompare(b.name, settings.language)), [settings.language]);
  const current = value ?? settings.passport ?? '';
  return (
    <select value={current} onChange={(e) => (onChange ? onChange(e.target.value) : update({ passport: e.target.value }))} className={className} aria-label={t('Passport')}>
      <option value="">{t('Choose your passport…')}</option>
      {options.map(o => <option key={o.code} value={o.code}>{o.name}</option>)}
    </select>
  );
};

export default PassportSelect;
