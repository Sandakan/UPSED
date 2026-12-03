import React from 'react';
import { useTranslation } from 'react-i18next';
import { Zap } from 'lucide-react';
import { BatteryChemistry, calculateActiveWatts } from '../../lib/battery';

export interface ActiveUpsProfileCardProps {
  uniqueId: string;
  upsName: string;
  onUpsNameChange: (val: string) => void;
  ratedVa: number;
  onRatedVaChange: (val: number) => void;
  powerFactor: number;
  onPowerFactorChange: (val: number) => void;
  batteryChemistry: BatteryChemistry;
  onBatteryChemistryChange: (val: BatteryChemistry) => void;
  batteryVoltage: number;
  onBatteryVoltageChange: (val: number) => void;
  batteryCapacityAh: number;
  onBatteryCapacityAhChange: (val: number) => void;
}

export const ActiveUpsProfileCard: React.FC<ActiveUpsProfileCardProps> = ({
  uniqueId,
  upsName,
  onUpsNameChange,
  ratedVa,
  onRatedVaChange,
  powerFactor,
  onPowerFactorChange,
  batteryChemistry,
  onBatteryChemistryChange,
  batteryVoltage,
  onBatteryVoltageChange,
  batteryCapacityAh,
  onBatteryCapacityAhChange,
}) => {
  const { t } = useTranslation(['settings', 'common']);
  const derivedWatts = calculateActiveWatts(ratedVa, powerFactor);

  return (
    <div
      className="rounded-2xl p-5 shadow-sm border transition space-y-4"
      style={{
        backgroundColor: 'var(--card-bg)',
        borderColor: 'var(--card-border)',
      }}
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center space-x-2.5 text-slate-200">
          <div className="p-2 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-400">
            <Zap className="w-4 h-4" />
          </div>
          <div>
            <h4 className="text-sm font-semibold text-slate-100">
              {t('settings:profileSection.title')}
            </h4>
            <p className="text-xs text-slate-400 mt-0.5">
              {t('settings:profileSection.desc')}
            </p>
          </div>
        </div>
        <span className="text-[10px] font-mono px-2.5 py-0.5 rounded-full bg-white/[0.04] text-slate-400 border border-white/[0.08]">
          ID: {uniqueId}
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1">
            {t('settings:profileSection.upsName')}
          </label>
          <input
            type="text"
            value={upsName}
            onChange={(e) => onUpsNameChange(e.target.value)}
            className="w-full bg-white/[0.03] border border-white/[0.08] rounded-xl px-3.5 py-2 text-xs text-slate-100 focus:outline-none focus:border-emerald-500/60 transition"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1">
            {t('settings:profileSection.ratedVa')}
          </label>
          <div className="flex items-center space-x-2">
            <input
              type="number"
              min="50"
              max="100000"
              step="50"
              value={ratedVa}
              onChange={(e) => onRatedVaChange(Number(e.target.value))}
              className="w-full bg-white/[0.03] border border-white/[0.08] rounded-xl px-3.5 py-2 text-xs font-mono text-slate-100 focus:outline-none focus:border-emerald-500/60 transition"
            />
            <span className="text-xs font-mono text-slate-400">VA</span>
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1">
            {t('settings:profileSection.powerFactor')}
          </label>
          <div className="flex items-center space-x-2">
            <select
              value={powerFactor}
              onChange={(e) => onPowerFactorChange(Number(e.target.value))}
              className="w-full bg-white/[0.03] border border-white/[0.08] rounded-xl px-3.5 py-2 text-xs text-slate-100 focus:outline-none focus:border-emerald-500/60 transition"
            >
              <option value={0.6}>0.6 ({t('settings:profileSection.topologyLineInteractive')})</option>
              <option value={0.8}>0.8 (Business / Server Prosumer)</option>
              <option value={0.9}>0.9 ({t('settings:profileSection.topologyOnline')})</option>
              <option value={1.0}>1.0 (Enterprise Unity)</option>
            </select>
            <span className="text-xs font-mono text-emerald-400 whitespace-nowrap">
              = {derivedWatts}W
            </span>
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1">
            {t('settings:profileSection.batteryChemistry')}
          </label>
          <select
            value={batteryChemistry}
            onChange={(e) => onBatteryChemistryChange(e.target.value as BatteryChemistry)}
            className="w-full bg-white/[0.03] border border-white/[0.08] rounded-xl px-3.5 py-2 text-xs text-slate-100 focus:outline-none focus:border-emerald-500/60 transition"
          >
            <option value="VRLA_SLA">{t('settings:profileSection.chemistryVrla')}</option>
            <option value="GEL">{t('settings:profileSection.chemistryGEL')}</option>
            <option value="LIFEPO4">{t('settings:profileSection.chemistryLiFePO4')}</option>
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1">
            {t('settings:profileSection.batteryVoltage')}
          </label>
          <select
            value={batteryVoltage}
            onChange={(e) => onBatteryVoltageChange(Number(e.target.value))}
            className="w-full bg-white/[0.03] border border-white/[0.08] rounded-xl px-3.5 py-2 text-xs text-slate-100 focus:outline-none focus:border-emerald-500/60 transition"
          >
            <option value={12}>12V (1 Battery)</option>
            <option value={24}>24V (2 Batteries - Standard)</option>
            <option value={36}>36V (3 Batteries)</option>
            <option value={48}>48V (4 Batteries)</option>
            <option value={72}>72V (6 Batteries)</option>
            <option value={96}>96V (8 Batteries)</option>
            <option value={192}>192V (16 Batteries - PRO906/910 Bank)</option>
            <option value={240}>240V (20 Batteries)</option>
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1">
            {t('settings:profileSection.batteryCapacity')}
          </label>
          <div className="flex items-center space-x-2">
            <input
              type="number"
              min="1.0"
              max="500.0"
              step="0.5"
              value={batteryCapacityAh}
              onChange={(e) => onBatteryCapacityAhChange(Number(e.target.value))}
              className="w-full bg-white/[0.03] border border-white/[0.08] rounded-xl px-3.5 py-2 text-xs font-mono text-slate-100 focus:outline-none focus:border-emerald-500/60 transition"
            />
            <span className="text-xs font-mono text-slate-400">Ah</span>
          </div>
        </div>
      </div>
    </div>
  );
};
