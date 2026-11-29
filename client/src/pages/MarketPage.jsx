import {
  AlertTriangle,
  ExternalLink,
  MapPin,
  RefreshCw,
  ShieldAlert,
  Sprout,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import ConfirmModal from '../components/ConfirmModal.jsx';
import CropSparkline from '../components/CropSparkline.jsx';
import DistrictSaturationCard from '../components/DistrictSaturationCard.jsx';
import ErrorBanner from '../components/ErrorBanner.jsx';
import HarvestPoolSection from '../components/HarvestPoolSection.jsx';
import { useApp } from '../context/AppContext.jsx';
import { SOIL_TYPE_OPTIONS } from '../data/regions.js';
import { getLanguageMeta } from '../data/translations.js';
import {
  fetchDistrictSowingStats,
  fetchMarketAdvisory,
  saveSelectedCropPlan,
} from '../services/api.js';
import { sanitizeAiText } from '../utils/sanitize.js';

export default function MarketPage() {
  const navigate = useNavigate();
  const {
    farmer,
    language,
    t,
    lastSoilScan,
    selectedCropPlan,
    setSelectedCropPlan,
    marketAdvisory,
    setMarketAdvisory,
  } = useApp();

  const langMeta = getLanguageMeta(language);

  const stateName = farmer?.state || '';
  const district = farmer?.district || '';
  const [selectedSoil, setSelectedSoil] = useState(
    lastSoilScan?.soilType || farmer?.soilType || ''
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [pendingCrop, setPendingCrop] = useState(null);
  const [liveDistrictStats, setLiveDistrictStats] = useState(null);

  useEffect(() => {
    if (!district) return;
    fetchDistrictSowingStats({ district })
      .then((res) => {
        if (res?.districtStats) setLiveDistrictStats(res.districtStats);
      })
      .catch(() => {
        // Optional when unauthenticated
      });
  }, [district]);

  useEffect(() => {
    if (!selectedSoil && (lastSoilScan?.soilType || farmer?.soilType)) {
      setSelectedSoil(lastSoilScan?.soilType || farmer?.soilType);
    }
  }, [lastSoilScan?.soilType, farmer?.soilType, selectedSoil]);

  const loadAdvisory = useCallback(
    async (soilValue) => {
      if (!district) return;
      setLoading(true);
      setError('');
      try {
        const data = await fetchMarketAdvisory({
          state: stateName || undefined,
          district,
          soil: soilValue || undefined,
          acres: farmer?.acres ?? undefined,
          budget: farmer?.budget ?? undefined,
          language: langMeta.code,
        });
        setMarketAdvisory(data);
      } catch (err) {
        setError(err.message || 'Failed to load live mandi advisory.');
      } finally {
        setLoading(false);
      }
    },
    [stateName, district, farmer?.acres, farmer?.budget, langMeta.code, setMarketAdvisory]
  );

  useEffect(() => {
    if (!district) return;
    const returnedDistrict = (marketAdvisory?.district || '').toLowerCase();
    const expectedDistrict = district.toLowerCase();
    const districtMatches =
      returnedDistrict === expectedDistrict ||
      returnedDistrict.startsWith(`${expectedDistrict},`);
    const soilMatches =
      !selectedSoil ||
      (marketAdvisory?.soil || '').toLowerCase() === selectedSoil.toLowerCase();
    const langMatches =
      (marketAdvisory?.language || '').toLowerCase() === langMeta.apiName.toLowerCase();

    const needsFetch = !marketAdvisory || !districtMatches || !soilMatches || !langMatches;

    if (needsFetch && !loading && !error) {
      loadAdvisory(selectedSoil);
    }
  }, [district, selectedSoil, langMeta.apiName, marketAdvisory, loading, error, loadAdvisory]);

  async function handleConfirmSwitch() {
    if (!pendingCrop) return;
    const layers = pendingCrop.layers;
    const planPayload = {
      mainCrop: sanitizeAiText(pendingCrop.crop),
      crop: sanitizeAiText(pendingCrop.crop),
      intercrop: sanitizeAiText(layers?.middleLayer?.crop || ''),
      borderCrop: sanitizeAiText(layers?.groundLayer?.crop || ''),
      intercropBenefit: sanitizeAiText(layers?.middleLayer?.benefit || ''),
      spacing: layers
        ? `${sanitizeAiText(layers.topLayer.rowSpacing)} main • ${sanitizeAiText(layers.middleLayer.rowSpacing)} mid • ${sanitizeAiText(layers.groundLayer.rowSpacing)} edge`
        : '',
      layers: layers
        ? {
            topLayer: {
              crop: sanitizeAiText(layers.topLayer.crop),
              rowSpacing: sanitizeAiText(layers.topLayer.rowSpacing),
              plantSpacing: sanitizeAiText(layers.topLayer.plantSpacing),
              benefit: sanitizeAiText(layers.topLayer.benefit),
            },
            middleLayer: {
              crop: sanitizeAiText(layers.middleLayer.crop),
              rowSpacing: sanitizeAiText(layers.middleLayer.rowSpacing),
              plantSpacing: sanitizeAiText(layers.middleLayer.plantSpacing),
              benefit: sanitizeAiText(layers.middleLayer.benefit),
            },
            groundLayer: {
              crop: sanitizeAiText(layers.groundLayer.crop),
              rowSpacing: sanitizeAiText(layers.groundLayer.rowSpacing),
              plantSpacing: sanitizeAiText(layers.groundLayer.plantSpacing),
              benefit: sanitizeAiText(layers.groundLayer.benefit),
            },
          }
        : undefined,
      timeline: Array.isArray(pendingCrop.timeline)
        ? pendingCrop.timeline.map((step) => ({
            day: sanitizeAiText(step.day),
            title: sanitizeAiText(step.title),
            detail: sanitizeAiText(step.detail),
          }))
        : [],
      estimatedProfitPerAcreINR: pendingCrop.estimatedProfitPerAcreINR,
      estimatedInputCostINR: pendingCrop.estimatedInputCostINR,
      expectedYieldQuintalsPerAcre: pendingCrop.expectedYieldQuintalsPerAcre,
      marketPricePerQuintalINR: pendingCrop.marketPricePerQuintalINR,
      durationDays: pendingCrop.durationDays,
      glutRisk: pendingCrop.glutRisk,
      reason: sanitizeAiText(pendingCrop.reason),
    };

    try {
      await saveSelectedCropPlan(planPayload);
      const statsRes = await fetchDistrictSowingStats({ district });
      if (statsRes?.districtStats) setLiveDistrictStats(statsRes.districtStats);
    } catch {
      // Persist locally if session cookie is not active yet
    }

    setSelectedCropPlan(planPayload);
    setPendingCrop(null);
    navigate('/app/plot');
  }

  if (!district) {
    return (
      <div className="px-4 pt-6 pb-4">
        <div className="kp-card p-5 text-center flex flex-col items-center gap-3">
          <div className="w-11 h-11 rounded-full bg-[#E8F5E9] text-[#1B5E20] flex items-center justify-center">
            <MapPin className="w-5 h-5" />
          </div>
          <h1 className="text-base font-bold text-[#111827]">
            {t('market.locationRequiredTitle')}
          </h1>
          <p className="text-xs text-[#4B5563] leading-relaxed">
            {t('market.locationRequiredDesc')}
          </p>
          <button
            type="button"
            onClick={() => navigate('/onboarding')}
            className="min-h-[44px] px-5 rounded-xl bg-[#1B5E20] text-[#FFFFFF] text-sm font-semibold cursor-pointer"
          >
            {t('market.setFarmProfileBtn')}
          </button>
        </div>
      </div>
    );
  }

  const glutWarning = marketAdvisory?.glutWarning;
  const districtStats = liveDistrictStats || marketAdvisory?.districtStats || null;
  const topCrops = Array.isArray(marketAdvisory?.topCrops) ? marketAdvisory.topCrops : [];
  const sources = Array.isArray(marketAdvisory?.sources) ? marketAdvisory.sources : [];
  const currentCropName = selectedCropPlan?.mainCrop || selectedCropPlan?.crop || '';
  const saferCropItem =
    topCrops.find(
      (c) =>
        sanitizeAiText(c.crop).toLowerCase() !== currentCropName.toLowerCase() &&
        c.glutRisk === 'Low'
    ) ||
    topCrops.find(
      (c) => sanitizeAiText(c.crop).toLowerCase() !== currentCropName.toLowerCase()
    ) ||
    topCrops[0] ||
    null;
  const soilChips = Array.from(
    new Set([selectedSoil, lastSoilScan?.soilType, ...SOIL_TYPE_OPTIONS].filter(Boolean))
  );

  return (
    <div className="px-4 md:px-6 pt-5 pb-6 flex flex-col gap-4">
      {/* Header */}
      <header className="flex items-start justify-between gap-2">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[#1B5E20]">
            {t('market.eyebrow')} • {district}
            {stateName ? `, ${stateName}` : ''}
          </p>
          <h1 className="text-xl font-bold text-[#111827] mt-0.5">{t('market.title')}</h1>
        </div>

        <button
          type="button"
          onClick={() => loadAdvisory(selectedSoil)}
          disabled={loading}
          className="min-h-[38px] px-3 rounded-xl bg-[#FFFFFF] border border-[#E5E7EB] text-xs font-semibold text-[#1B5E20] flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>{t('market.refresh')}</span>
        </button>
      </header>

      {/* Soil Filter Chips */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {soilChips.map((soil) => {
          const active = selectedSoil === soil;
          return (
            <button
              key={soil}
              type="button"
              onClick={() => setSelectedSoil(soil)}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap border transition-colors cursor-pointer ${
                active
                  ? 'bg-[#1B5E20] text-[#FFFFFF] border-[#1B5E20]'
                  : 'bg-[#FFFFFF] text-[#4B5563] border-[#E5E7EB] hover:border-[#1B5E20]'
              }`}
            >
              {soil}
            </button>
          );
        })}
      </div>

      <ErrorBanner
        message={error}
        onRetry={() => loadAdvisory(selectedSoil)}
        retryLabel={t('common.retry')}
      />

      {loading && !marketAdvisory ? (
        <div className="flex flex-col gap-3" aria-label="Loading market advisory">
          <div className="kp-card p-4 space-y-2.5">
            <div className="h-4 w-40 rounded bg-[#E5E7EB] animate-pulse" />
            <div className="h-3 w-full rounded bg-[#F3F4F6] animate-pulse" />
            <div className="h-3 w-4/5 rounded bg-[#F3F4F6] animate-pulse" />
          </div>
          {[1, 2].map((skeleton) => (
            <div key={skeleton} className="kp-card p-4 space-y-3">
              <div className="flex justify-between">
                <div className="h-5 w-32 rounded bg-[#E5E7EB] animate-pulse" />
                <div className="h-5 w-20 rounded bg-[#E5E7EB] animate-pulse" />
              </div>
              <div className="h-12 w-full rounded-xl bg-[#F3F4F6] animate-pulse" />
              <div className="h-10 w-full rounded-xl bg-[#E5E7EB] animate-pulse" />
            </div>
          ))}
        </div>
      ) : (
        <>
          {/* Live Glut Warning Card from gemini-decision-1 */}
          {glutWarning && (
            <section className="kp-alert-card p-4" aria-label="Market glut warning">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ShieldAlert className="w-5 h-5 text-[#D84315] shrink-0" />
                  <h2 className="text-sm font-bold text-[#8E2A0B]">
                    {glutWarning.active ? t('market.glutWarning') : t('market.supplyWatch')}
                  </h2>
                </div>
                <span className="px-2.5 py-0.5 rounded-full bg-[#FFFFFF] border border-[#F5C5A3] text-[11px] font-bold text-[#D84315]">
                  {glutWarning.severity} • {Math.round((glutWarning.probability || 0) * 100)}%
                </span>
              </div>

              <p className="text-xs text-[#5E240E] mt-2 leading-relaxed">
                {sanitizeAiText(glutWarning.message)}
              </p>

              {Array.isArray(glutWarning.riskyCrops) && glutWarning.riskyCrops.length > 0 && (
                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-bold text-[#8E2A0B] flex items-center gap-1">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    {t('market.avoidCrops')}
                  </span>
                  {glutWarning.riskyCrops.map((crop) => (
                    <span
                      key={crop}
                      className="px-2 py-0.5 rounded-md bg-[#FFFFFF] border border-[#F5C5A3] text-[11px] font-semibold text-[#D84315]"
                    >
                      {sanitizeAiText(crop)}
                    </span>
                  ))}
                </div>
              )}
            </section>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Top Recommended Crops (Primary Web Column) */}
            <section className="lg:col-span-7 flex flex-col gap-3">
              <h2 className="text-sm font-bold text-[#111827] flex items-center gap-1.5">
                <Sprout className="w-4 h-4 text-[#1B5E20]" />
                <span>
                  {t('market.topCropsTitle')}
                  {selectedSoil ? ` (${selectedSoil})` : ''}
                </span>
              </h2>

              {!loading && topCrops.length === 0 && (
                <div className="kp-card p-4 text-xs text-[#4B5563]">
                  {t('market.noAdvisoryYet')}
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {topCrops.map((item, idx) => {
              const cropName = sanitizeAiText(item.crop);
              const isActivePlan =
                selectedCropPlan?.mainCrop?.toLowerCase() === cropName.toLowerCase();
              const hasTrend = typeof item.priceTrendPercent === 'number';
              const trendPct = hasTrend ? Number(item.priceTrendPercent.toFixed(1)) : null;
              const historyPoints = Array.isArray(item.priceHistoryPoints)
                ? item.priceHistoryPoints
                : [];

              return (
                <article
                  key={`${cropName}-${idx}`}
                  className="kp-card kp-card-interactive p-4 md:p-5 flex flex-col justify-between"
                >
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="text-base font-bold text-[#111827]">{cropName}</h3>
                          {typeof item.matchPercent === 'number' && (
                            <span className="px-2.5 py-0.5 rounded-full bg-[#E8F5E9] border border-[#C8E6C9] text-[#1B5E20] text-[11px] font-bold kp-tabular">
                              {Math.round(item.matchPercent)}
                              {t('market.matchSuffix')}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-[#4B5563] mt-1.5 flex items-center gap-1.5 flex-wrap kp-tabular">
                          <span>
                            {item.durationDays} {t('market.daysLabel')}
                          </span>
                          <span aria-hidden="true">•</span>
                          <span>
                            {t('market.glutRiskLabel')}{' '}
                            <span
                              className={`font-semibold ${
                                item.glutRisk === 'Low'
                                  ? 'text-[#1B5E20]'
                                  : item.glutRisk === 'High'
                                    ? 'text-[#D84315]'
                                    : 'text-[#8E5B0B]'
                              }`}
                            >
                              {item.glutRisk}
                            </span>
                          </span>
                        </p>
                      </div>

                      <div className="text-right shrink-0">
                        <p className="text-[11px] font-medium text-[#6B7280]">
                          {t('market.estNetProfit')}
                        </p>
                        <p className="text-base md:text-lg font-bold text-[#1B5E20] kp-tabular">
                          ₹{Number(item.estimatedProfitPerAcreINR).toLocaleString('en-IN')}/{t('common.acresShort')}
                        </p>
                      </div>
                    </div>

                    {/* Live Mandi Price + Optional Real Trend % & Sparkline */}
                    <div className="mt-3.5 rounded-xl bg-[#F7F8F4] border border-[#E3E6DE] p-3 flex items-center justify-between gap-3">
                      <div>
                        <p className="text-[11px] font-medium text-[#6B7280]">
                          {t('market.mandiPrice')}
                        </p>
                        <div className="flex items-center gap-2 mt-0.5">
                          <span className="text-sm font-bold text-[#111827] kp-tabular">
                            ₹{Number(item.marketPricePerQuintalINR).toLocaleString('en-IN')}/qtl
                          </span>
                          {hasTrend && (
                            <span
                              className={`inline-flex items-center gap-0.5 text-[11px] font-bold kp-tabular ${
                                trendPct >= 0 ? 'text-[#1B5E20]' : 'text-[#D84315]'
                              }`}
                            >
                              {trendPct >= 0 ? (
                                <TrendingUp className="w-3 h-3" />
                              ) : (
                                <TrendingDown className="w-3 h-3" />
                              )}
                              {trendPct >= 0 ? `+${trendPct}%` : `${trendPct}%`}
                            </span>
                          )}
                        </div>
                      </div>

                      {historyPoints.length >= 2 ? (
                        <CropSparkline
                          points={historyPoints}
                          positive={trendPct == null ? true : trendPct >= 0}
                        />
                      ) : (
                        <span className="text-[11px] font-medium text-[#4B5563] kp-tabular">
                          {t('market.yieldLabel')} {item.expectedYieldQuintalsPerAcre} qtl/{t('common.acresShort')}
                        </span>
                      )}
                    </div>

                    <p className="text-xs text-[#4B5563] mt-3 leading-relaxed">
                      {sanitizeAiText(item.reason)}
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={isActivePlan}
                    onClick={() => setPendingCrop(item)}
                    className={`w-full min-h-[44px] mt-4 rounded-xl text-sm font-semibold transition-colors cursor-pointer ${
                      isActivePlan
                        ? 'bg-[#E8F5E9] text-[#1B5E20] border border-[#C8E6C9] cursor-default'
                        : 'bg-[#1B5E20] text-[#FFFFFF] hover:bg-[#154A19]'
                    }`}
                  >
                    {isActivePlan ? t('market.activePlan') : t('market.useThisPlan')}
                  </button>
                </article>
              );
            })}
              </div>

            {sources.length > 0 && (
              <div className="kp-card p-3">
                <p className="text-[11px] font-bold text-[#4B5563] mb-1.5">
                  {t('market.liveSources')}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {sources.slice(0, 4).map((src, i) => (
                    <a
                      key={`${src.url}-${i}`}
                      href={src.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#F7F8F4] border border-[#E5E7EB] text-[10px] font-medium text-[#1B5E20] max-w-full truncate"
                    >
                      <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                      <span className="truncate">{sanitizeAiText(src.title)}</span>
                    </a>
                  ))}
                </div>
              </div>
            )}
          </section>

            <div className="lg:col-span-5 flex flex-col gap-4">
              {/* District Sowing Saturation (Anti-Herd Card) */}
              <DistrictSaturationCard
                districtStats={districtStats}
                currentCropName={currentCropName}
                glutWarningActive={Boolean(glutWarning?.active)}
                saferCropName={saferCropItem ? sanitizeAiText(saferCropItem.crop) : ''}
                onSwitchSaferCrop={saferCropItem ? () => setPendingCrop(saferCropItem) : undefined}
              />

              {/* Sell Together Collective Harvest Pool */}
              <HarvestPoolSection
                district={district}
                preferredCrop={currentCropName || (saferCropItem ? sanitizeAiText(saferCropItem.crop) : '')}
              />
            </div>
          </div>
        </>
      )}

      <ConfirmModal
        open={Boolean(pendingCrop)}
        language={langMeta.code}
        currentCrop={selectedCropPlan?.mainCrop || 'None selected'}
        nextCrop={pendingCrop ? sanitizeAiText(pendingCrop.crop) : ''}
        estimatedInputCost={pendingCrop?.estimatedInputCostINR}
        estimatedProfit={pendingCrop?.estimatedProfitPerAcreINR}
        onCancel={() => setPendingCrop(null)}
        onConfirm={handleConfirmSwitch}
      />
    </div>
  );
}
