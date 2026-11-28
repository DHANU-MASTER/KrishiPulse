import { CalendarDays, Droplets, Wind } from 'lucide-react';
import { useApp } from '../context/AppContext.jsx';

export default function WeatherActionCalendar({ schedule = [] }) {
  const { t } = useApp();

  if (!Array.isArray(schedule) || schedule.length === 0) {
    return null;
  }

  return (
    <section className="kp-card p-4 flex flex-col gap-3" aria-label="7-Day Weather Action Schedule">
      <div>
        <div className="flex items-center gap-1.5">
          <CalendarDays className="w-4 h-4 text-[#1B5E20]" />
          <h2 className="text-sm font-bold text-[#111827]">{t('calendar.title')}</h2>
        </div>
        <p className="text-xs text-[#4B5563] mt-0.5">{t('calendar.subtitle')}</p>
      </div>

      <div className="flex gap-2.5 overflow-x-auto pb-1 snap-x">
        {schedule.map((day) => {
          const d = new Date(`${day.date}T00:00:00`);
          const label = Number.isNaN(d.getTime())
            ? day.date
            : d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric' });

          const irrigationText =
            day.irrigationAction === 'Skip'
              ? t('calendar.skip')
              : day.irrigationAction === 'Light'
                ? t('calendar.light')
                : t('calendar.irrigate');

          const sprayText =
            day.sprayWindow === 'Avoid'
              ? t('calendar.sprayAvoid')
              : day.sprayWindow === 'Caution'
                ? t('calendar.sprayCaution')
                : t('calendar.sprayGood');

          return (
            <div
              key={day.date}
              className="min-w-[128px] shrink-0 snap-start rounded-xl bg-[#F7F8F4] border border-[#E5E7EB] p-2.5 flex flex-col gap-1.5"
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-xs font-bold text-[#111827]">{label}</span>
                {day.tempMaxC != null && (
                  <span className="text-[11px] font-semibold text-[#4B5563]">
                    {Math.round(day.tempMaxC)}°C
                  </span>
                )}
              </div>

              <div className="flex items-center justify-between text-[10px] text-[#4B5563]">
                <span className="inline-flex items-center gap-0.5">
                  <Droplets className="w-3 h-3 text-[#1976D2]" />
                  {day.rainMm}mm
                </span>
                <span className="inline-flex items-center gap-0.5">
                  <Wind className="w-3 h-3 text-[#4B5563]" />
                  {Math.round(day.maxWindKmh)}km/h
                </span>
              </div>

              <span
                className={`px-2 py-0.5 rounded-md text-[10px] font-bold text-center ${
                  day.irrigationAction === 'Skip'
                    ? 'bg-[#FFF3E0] text-[#D84315]'
                    : day.irrigationAction === 'Light'
                      ? 'bg-[#E8F5E9] text-[#1B5E20]'
                      : 'bg-[#FFFFFF] border border-[#C8E6C9] text-[#1B5E20]'
                }`}
              >
                {irrigationText}
              </span>

              <span
                className={`px-2 py-0.5 rounded-md text-[10px] font-bold text-center ${
                  day.sprayWindow === 'Avoid'
                    ? 'bg-[#FFF3E0] text-[#D84315]'
                    : day.sprayWindow === 'Caution'
                      ? 'bg-[#FFFFFF] border border-[#F5C5A3] text-[#8E5B0B]'
                      : 'bg-[#E8F5E9] text-[#1B5E20]'
                }`}
              >
                {sprayText}
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
}
