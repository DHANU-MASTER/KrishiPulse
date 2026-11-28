import { LAND_UNITS, sanitizeDecimalInput } from '../data/regions.js';

export default function LandSizeField({
  id = 'land-size-input',
  sizeLabel = 'Land Size',
  unitLabel = 'Unit',
  landSize,
  landUnit = 'acres',
  onSizeChange,
  onUnitChange,
  unitLabels = {
    acres: 'Acres',
    guntas: 'Guntas',
    hectares: 'Hectares',
  },
}) {
  return (
    <div className="grid grid-cols-5 gap-2.5">
      <div className="col-span-3">
        <label htmlFor={id} className="block text-xs font-semibold text-[#4B5563] mb-1.5">
          {sizeLabel}
        </label>
        <input
          id={id}
          type="text"
          inputMode="decimal"
          placeholder="e.g., 2 or 1.5"
          value={landSize}
          onChange={(e) => onSizeChange(sanitizeDecimalInput(e.target.value))}
          className="w-full min-h-[46px] px-3.5 rounded-xl border border-[#D1D5DB] bg-[#FFFFFF] focus:border-[#1B5E20] text-sm font-medium text-[#111827] outline-none"
        />
      </div>

      <div className="col-span-2">
        <label
          htmlFor={`${id}-unit`}
          className="block text-xs font-semibold text-[#4B5563] mb-1.5"
        >
          {unitLabel}
        </label>
        <select
          id={`${id}-unit`}
          value={landUnit}
          onChange={(e) => onUnitChange(e.target.value)}
          className="w-full min-h-[46px] px-2.5 rounded-xl border border-[#D1D5DB] bg-[#FFFFFF] focus:border-[#1B5E20] text-sm font-medium text-[#111827] outline-none cursor-pointer"
        >
          {LAND_UNITS.map((unit) => (
            <option key={unit} value={unit}>
              {unitLabels[unit] || unit}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}
