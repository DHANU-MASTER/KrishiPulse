import { useState } from 'react';
import { createTranslator } from '../data/translations.js';

export default function PlotSvgBlueprint({
  layers,
  acres,
  budget,
  soil,
  district,
  language = 'en',
}) {
  const t = createTranslator(language);
  const [selectedLayerKey, setSelectedLayerKey] = useState('top');

  if (!layers?.topLayer || !layers?.middleLayer || !layers?.groundLayer) {
    return null;
  }

  const numericAcres = Number(acres) > 0 ? Number(acres) : null;
  const acShort = t('common.acresShort');
  const norm = (layer) => ({
    crop: layer.crop || layer.cropName || '',
    rowSpacing: layer.rowSpacing || '',
    plantSpacing: layer.plantSpacing || '',
    benefit: layer.benefit || layer.reason || '',
    areaPercent: layer.areaPercent,
  });

  const topLayer = norm(layers.topLayer);
  const middleLayer = norm(layers.middleLayer);
  const groundLayer = norm(layers.groundLayer);

  const topPct = topLayer.areaPercent || 60;
  const midPct = middleLayer.areaPercent || 30;
  const groundPct = groundLayer.areaPercent || 10;

  const layerDetails = {
    top: {
      badge: t('plot.mainCropLabel'),
      color: '#1B5E20',
      crop: topLayer.crop,
      rowSpacing: topLayer.rowSpacing,
      plantSpacing: topLayer.plantSpacing,
      area: numericAcres
        ? `${((numericAcres * topPct) / 100).toFixed(2)} ${acShort} (${topPct}%)`
        : `${topPct}%`,
      benefit: topLayer.benefit,
    },
    middle: {
      badge: t('plot.intercropLabel'),
      color: '#689F38',
      crop: middleLayer.crop,
      rowSpacing: middleLayer.rowSpacing,
      plantSpacing: middleLayer.plantSpacing,
      area: numericAcres
        ? `${((numericAcres * midPct) / 100).toFixed(2)} ${acShort} (${midPct}%)`
        : `${midPct}%`,
      benefit: middleLayer.benefit,
    },
    ground: {
      badge: t('plot.borderLabel'),
      color: '#D84315',
      crop: groundLayer.crop,
      rowSpacing: groundLayer.rowSpacing,
      plantSpacing: groundLayer.plantSpacing,
      area: numericAcres
        ? `${((numericAcres * groundPct) / 100).toFixed(2)} ${acShort} (${groundPct}%)`
        : `${groundPct}%`,
      benefit: groundLayer.benefit,
    },
  };

  const strips = [
    { id: 't1', key: 'top', y: 42, h: 22 },
    { id: 'm1', key: 'middle', y: 68, h: 17 },
    { id: 't2', key: 'top', y: 89, h: 22 },
    { id: 'm2', key: 'middle', y: 115, h: 17 },
    { id: 't3', key: 'top', y: 136, h: 22 },
    { id: 'm3', key: 'middle', y: 162, h: 17 },
    { id: 't4', key: 'top', y: 183, h: 22 },
    { id: 'g1', key: 'ground', y: 209, h: 14 },
  ];

  const activeDetail = layerDetails[selectedLayerKey] || layerDetails.top;

  const metaParts = [
    district || null,
    soil || null,
    budget != null ? `₹${Number(budget).toLocaleString('en-IN')}` : null,
  ].filter(Boolean);

  return (
    <div className="kp-card p-4">
      <div className="flex items-center justify-between gap-2 mb-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[#1B5E20]">
            {t('plot.blueprintTitle')}
          </p>
          {metaParts.length > 0 && (
            <p className="text-xs text-[#4B5563] mt-0.5">{metaParts.join(' • ')}</p>
          )}
        </div>
        <span className="px-2.5 py-1 rounded-full bg-[#E8F5E9] text-[#1B5E20] text-xs font-semibold shrink-0">
          3-Layer Plan
        </span>
      </div>

      <div className="w-full overflow-hidden rounded-xl border border-[#E5E7EB] bg-[#F7F8F4]">
        <svg
          viewBox="0 0 360 300"
          className="w-full h-auto block"
          role="img"
          aria-label={`3-Layer Multi-Crop Blueprint: Top ${topLayer.crop}, Middle ${middleLayer.crop}, Ground ${groundLayer.crop}`}
        >
          <rect x="0" y="0" width="360" height="300" fill="#F7F8F4" />

          {/* North Arrow */}
          <g transform="translate(322, 12)">
            <circle cx="12" cy="12" r="11" fill="#FFFFFF" stroke="#D1D5DB" strokeWidth="1" />
            <path d="M12 4L15.5 11H8.5L12 4Z" fill="#1B5E20" />
            <text
              x="12"
              y="20"
              textAnchor="middle"
              fontSize="7.5"
              fontWeight="700"
              fill="#111827"
            >
              N
            </text>
          </g>

          {/* Ground / Root Layer Dotted Bed-Edge Border */}
          <rect
            x="16"
            y="18"
            width="328"
            height="242"
            rx="14"
            fill="#FFF3E0"
            stroke="#D84315"
            strokeWidth={selectedLayerKey === 'ground' ? '3' : '2.2'}
            strokeDasharray="6 4"
            className="cursor-pointer"
            onClick={() => setSelectedLayerKey('ground')}
          />

          {/* Inner Cultivable Field */}
          <rect
            x="38"
            y="34"
            width="284"
            height="200"
            rx="8"
            fill="#FFFFFF"
            stroke="#C8D6C0"
            strokeWidth="1.5"
          />

          {/* 3-Layer Canopy Rows */}
          {strips.map((strip) => {
            const info = layerDetails[strip.key];
            const isSelected = selectedLayerKey === strip.key;
            const labelText =
              strip.key === 'top'
                ? `TOP (${topLayer.rowSpacing}): ${topLayer.crop}`
                : strip.key === 'middle'
                  ? `MID (${middleLayer.rowSpacing}): ${middleLayer.crop}`
                  : `GROUND (${groundLayer.rowSpacing}): ${groundLayer.crop}`;

            return (
              <g
                key={strip.id}
                className="cursor-pointer"
                onClick={() => setSelectedLayerKey(strip.key)}
              >
                <rect
                  x="44"
                  y={strip.y}
                  width="246"
                  height={strip.h}
                  rx="4.5"
                  fill={info.color}
                  stroke={isSelected ? '#1976D2' : 'none'}
                  strokeWidth={isSelected ? '2' : '0'}
                />
                <text
                  x="52"
                  y={strip.y + strip.h / 2 + 3.2}
                  fontSize="8.5"
                  fontWeight="600"
                  fill="#FFFFFF"
                >
                  {labelText}
                </text>
              </g>
            );
          })}

          {/* Top-Layer Row-to-Row Dimension Callout */}
          <g transform="translate(296, 42)">
            <line x1="6" y1="0" x2="6" y2="47" stroke="#111827" strokeWidth="1.2" />
            <line x1="2" y1="0" x2="10" y2="0" stroke="#111827" strokeWidth="1.2" />
            <line x1="2" y1="47" x2="10" y2="47" stroke="#111827" strokeWidth="1.2" />
            <text
              x="14"
              y="26"
              fontSize="8"
              fontWeight="700"
              fill="#111827"
              transform="rotate(90, 14, 26)"
              textAnchor="middle"
            >
              {topLayer.rowSpacing}
            </text>
          </g>

          {/* Bed-Edge Ground Layer Callout */}
          <rect
            x="66"
            y="248"
            width="228"
            height="18"
            rx="9"
            fill="#D84315"
            className="cursor-pointer"
            onClick={() => setSelectedLayerKey('ground')}
          />
          <text
            x="180"
            y="260"
            textAnchor="middle"
            fontSize="8.5"
            fontWeight="700"
            fill="#FFFFFF"
            className="pointer-events-none"
          >
            BED EDGE ({groundLayer.rowSpacing}): {groundLayer.crop.toUpperCase()}
          </text>

          <text
            x="180"
            y="286"
            textAnchor="middle"
            fontSize="9"
            fontWeight="600"
            fill="#4B5563"
          >
            {t('plot.tapRowHint')}
          </text>
        </svg>
      </div>

      {/* Selected Layer Spacing Detail Box */}
      <div className="mt-3 rounded-xl bg-[#F7F8F4] border border-[#E5E7EB] p-3">
        <div className="flex items-center justify-between gap-2">
          <span
            className="px-2 py-0.5 rounded-md text-[11px] font-bold text-[#FFFFFF]"
            style={{ backgroundColor: activeDetail.color }}
          >
            {activeDetail.badge}
          </span>
          <span className="text-[11px] font-semibold text-[#4B5563]">{activeDetail.area}</span>
        </div>

        <p className="text-sm font-bold text-[#111827] mt-1.5">{activeDetail.crop}</p>

        <div className="grid grid-cols-2 gap-2 mt-2 text-xs">
          <div className="rounded-lg bg-[#FFFFFF] border border-[#E5E7EB] px-2.5 py-1.5">
            <span className="text-[#4B5563]">{t('plot.rowSpacing')}: </span>
            <span className="font-bold text-[#111827]">{activeDetail.rowSpacing}</span>
          </div>
          <div className="rounded-lg bg-[#FFFFFF] border border-[#E5E7EB] px-2.5 py-1.5">
            <span className="text-[#4B5563]">{t('plot.plantSpacing')}: </span>
            <span className="font-bold text-[#111827]">{activeDetail.plantSpacing}</span>
          </div>
        </div>

        <p className="text-xs text-[#4B5563] mt-2 leading-relaxed">{activeDetail.benefit}</p>
      </div>

      {/* 3-Layer Quick Selector Cards */}
      <div className="grid grid-cols-3 gap-2 mt-3">
        {[
          { key: 'top', label: t('plot.mainCropLabel'), data: topLayer, bg: '#E8F5E9', border: '#C8E6C9', text: '#1B5E20' },
          { key: 'middle', label: t('plot.intercropLabel'), data: middleLayer, bg: '#F1F8E9', border: '#DCEDC8', text: '#33691E' },
          { key: 'ground', label: t('plot.borderLabel'), data: groundLayer, bg: '#FFF3E0', border: '#F5D5B5', text: '#D84315' },
        ].map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => setSelectedLayerKey(item.key)}
            className={`rounded-xl p-2 text-left border transition-colors cursor-pointer ${
              selectedLayerKey === item.key ? 'ring-2 ring-[#1976D2]' : ''
            }`}
            style={{ backgroundColor: item.bg, borderColor: item.border }}
          >
            <p className="text-[10px] font-bold truncate" style={{ color: item.text }}>
              {item.label}
            </p>
            <p className="text-xs font-bold text-[#111827] mt-0.5 truncate">{item.data.crop}</p>
            <p className="text-[10px] text-[#4B5563] truncate">{item.data.rowSpacing}</p>
          </button>
        ))}
      </div>
    </div>
  );
}
