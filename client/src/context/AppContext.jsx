import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { createTranslator, normalizeLanguageCode } from '../data/translations.js';

const STORAGE_KEY = 'krishipulse_app_state_v4';
export const OFFLINE_MULTI_CROP_KEY = 'krishipulse_last_multi_crop_plan_v1';

const DEFAULT_STATE = {
  isAuthenticated: false,
  farmer: {
    phone: '',
    name: '',
    village: '',
    taluk: '',
    district: '',
    state: '',
    landSize: null,
    landUnit: 'acres',
    acres: null,
    budget: null,
    lat: null,
    lon: null,
    soilType: '',
    irrigationType: '',
    profileComplete: false,
  },
  language: 'en',
  hasSeenGuide: false,
  lastSoilScan: null,
  lastLeafScan: null,
  expenses: [],
  selectedCropPlan: null,
  multiCropPlan: null,
  marketAdvisory: null,
};

function loadInitialState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_STATE;
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_STATE,
      ...parsed,
      language: normalizeLanguageCode(parsed.language),
      farmer: {
        ...DEFAULT_STATE.farmer,
        ...(parsed.farmer || {}),
      },
      lastSoilScan: parsed.lastSoilScan || null,
      lastLeafScan: parsed.lastLeafScan || null,
      expenses: Array.isArray(parsed.expenses) ? parsed.expenses : [],
      selectedCropPlan: parsed.selectedCropPlan || null,
      multiCropPlan: parsed.multiCropPlan || null,
      marketAdvisory: parsed.marketAdvisory || null,
    };
  } catch {
    return DEFAULT_STATE;
  }
}

function hydrateFromServerFarmer(prev, serverFarmer) {
  if (!serverFarmer) return prev;

  const latestServerScan =
    Array.isArray(serverFarmer.soilScans) && serverFarmer.soilScans.length > 0
      ? serverFarmer.soilScans[0]
      : null;

  const nextLastSoilScan = latestServerScan
    ? {
        ...latestServerScan,
        imagePreviewUrl: prev.lastSoilScan?.imagePreviewUrl || '',
      }
    : prev.lastSoilScan;

  const latestLeafScan =
    Array.isArray(serverFarmer.leafScans) && serverFarmer.leafScans.length > 0
      ? serverFarmer.leafScans[0]
      : null;

  const nextLastLeafScan = latestLeafScan
    ? {
        ...latestLeafScan,
        imagePreviewUrl: prev.lastLeafScan?.imagePreviewUrl || '',
      }
    : prev.lastLeafScan;

  const latestServerMultiCropPlan =
    Array.isArray(serverFarmer.multiCropPlans) && serverFarmer.multiCropPlans.length > 0
      ? serverFarmer.multiCropPlans[0]
      : null;

  const mergedFarmer = {
    ...prev.farmer,
    phone: serverFarmer.phone || prev.farmer.phone,
    name: serverFarmer.name ?? prev.farmer.name,
    village: serverFarmer.village ?? prev.farmer.village,
    taluk: serverFarmer.taluk ?? prev.farmer.taluk,
    district: serverFarmer.district ?? prev.farmer.district,
    state: serverFarmer.state ?? prev.farmer.state,
    landSize: serverFarmer.landSize ?? serverFarmer.acres ?? prev.farmer.landSize,
    landUnit: serverFarmer.landUnit || prev.farmer.landUnit || 'acres',
    acres: serverFarmer.acres ?? prev.farmer.acres,
    budget: serverFarmer.budget ?? prev.farmer.budget,
    lat: typeof serverFarmer.lat === 'number' ? serverFarmer.lat : prev.farmer.lat,
    lon: typeof serverFarmer.lon === 'number' ? serverFarmer.lon : prev.farmer.lon,
    soilType: serverFarmer.soilType ?? prev.farmer.soilType ?? '',
    irrigationType: serverFarmer.irrigationType ?? prev.farmer.irrigationType ?? '',
    profileComplete: Boolean(
      serverFarmer.profileComplete || (serverFarmer.name && serverFarmer.district)
    ),
  };

  return {
    ...prev,
    isAuthenticated: true,
    farmer: mergedFarmer,
    lastSoilScan: nextLastSoilScan,
    lastLeafScan: nextLastLeafScan,
    expenses: Array.isArray(serverFarmer.expenses) ? serverFarmer.expenses : prev.expenses,
    selectedCropPlan: serverFarmer.selectedCropPlan || prev.selectedCropPlan,
    multiCropPlan: latestServerMultiCropPlan || prev.multiCropPlan,
  };
}

const AppContext = createContext(null);

export function AppProvider({ children }) {
  const [state, setState] = useState(loadInitialState);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      try {
        const leanState = {
          ...state,
          multiCropPlan: state.multiCropPlan
            ? { ...state.multiCropPlan, planImage: null }
            : null,
        };
        localStorage.setItem(STORAGE_KEY, JSON.stringify(leanState));
      } catch {
        // Ignore storage quota errors
      }
    }

    if (state.multiCropPlan) {
      try {
        localStorage.setItem(OFFLINE_MULTI_CROP_KEY, JSON.stringify(state.multiCropPlan));
      } catch {
        try {
          localStorage.setItem(
            OFFLINE_MULTI_CROP_KEY,
            JSON.stringify({ ...state.multiCropPlan, planImage: null })
          );
        } catch {
          // Ignore storage quota errors
        }
      }
    }
  }, [state]);

  const setAuthSession = useCallback(({ phone, farmer }) => {
    setState((prev) => {
      const hydrated = hydrateFromServerFarmer(prev, farmer);
      return {
        ...hydrated,
        isAuthenticated: true,
        farmer: {
          ...hydrated.farmer,
          phone: phone || hydrated.farmer.phone,
        },
      };
    });
  }, []);

  const setFarmerProfile = useCallback((profile) => {
    setState((prev) => hydrateFromServerFarmer(prev, { ...profile, profileComplete: true }));
  }, []);

  const syncFarmerProfile = useCallback((profile) => {
    if (!profile) return;
    setState((prev) => hydrateFromServerFarmer(prev, profile));
  }, []);

  const updateFarmerLand = useCallback(({ landSize, landUnit, acres }) => {
    setState((prev) => ({
      ...prev,
      farmer: {
        ...prev.farmer,
        landSize: landSize !== undefined ? landSize : prev.farmer.landSize,
        landUnit: landUnit || prev.farmer.landUnit,
        acres: acres !== undefined ? acres : prev.farmer.acres,
      },
    }));
  }, []);

  const updateFarmerAcres = useCallback((nextAcres) => {
    const parsed = Number(nextAcres);
    if (!Number.isFinite(parsed)) return;
    const clamped = Math.max(0.1, Math.min(10000, parsed));
    const rounded = Number(clamped.toFixed(2));
    setState((prev) => ({
      ...prev,
      farmer: {
        ...prev.farmer,
        landSize: rounded,
        landUnit: 'acres',
        acres: rounded,
      },
    }));
  }, []);

  const updateFarmerLocation = useCallback(({ lat, lon }) => {
    setState((prev) => ({
      ...prev,
      farmer: {
        ...prev.farmer,
        lat: typeof lat === 'number' ? lat : prev.farmer.lat,
        lon: typeof lon === 'number' ? lon : prev.farmer.lon,
      },
    }));
  }, []);

  const setLanguage = useCallback((language) => {
    const code = normalizeLanguageCode(language);
    setState((prev) => ({ ...prev, language: code }));
  }, []);

  const markGuideSeen = useCallback(() => {
    setState((prev) => ({ ...prev, hasSeenGuide: true }));
  }, []);

  const setLastSoilScan = useCallback((scanData) => {
    setState((prev) => ({
      ...prev,
      lastSoilScan: scanData
        ? {
            ...scanData,
            timestamp: scanData.timestamp || new Date().toISOString(),
          }
        : null,
    }));
  }, []);

  const setLastLeafScan = useCallback((scanData) => {
    setState((prev) => ({
      ...prev,
      lastLeafScan: scanData
        ? {
            ...scanData,
            timestamp: scanData.timestamp || new Date().toISOString(),
          }
        : null,
    }));
  }, []);

  const setExpenses = useCallback((expenses) => {
    setState((prev) => ({
      ...prev,
      expenses: Array.isArray(expenses) ? expenses : [],
    }));
  }, []);

  const setMarketAdvisory = useCallback((marketAdvisory) => {
    setState((prev) => ({ ...prev, marketAdvisory }));
  }, []);

  const setSelectedCropPlan = useCallback((planData) => {
    setState((prev) => ({
      ...prev,
      selectedCropPlan: planData
        ? {
            ...planData,
            selectedAt: planData.selectedAt || new Date().toISOString(),
          }
        : null,
    }));
  }, []);

  const setMultiCropPlan = useCallback((planData) => {
    setState((prev) => ({
      ...prev,
      multiCropPlan: planData || null,
    }));
  }, []);

  const resetSession = useCallback(() => {
    setState(DEFAULT_STATE);
    try {
      localStorage.removeItem(STORAGE_KEY);
      localStorage.removeItem(OFFLINE_MULTI_CROP_KEY);
    } catch {
      // Ignore storage error
    }
  }, []);

  const t = useMemo(() => createTranslator(state.language), [state.language]);

  const value = useMemo(
    () => ({
      ...state,
      t,
      phone: state.farmer.phone,
      soilScan: state.lastSoilScan,
      activeCropPlan: state.selectedCropPlan,
      setAuthSession,
      setFarmerProfile,
      syncFarmerProfile,
      updateFarmerLand,
      updateFarmerAcres,
      updateFarmerLocation,
      setLanguage,
      markGuideSeen,
      setLastSoilScan,
      setSoilScan: setLastSoilScan,
      setLastLeafScan,
      setExpenses,
      setMarketAdvisory,
      setSelectedCropPlan,
      setMultiCropPlan,
      resetSession,
    }),
    [
      state,
      t,
      setAuthSession,
      setFarmerProfile,
      syncFarmerProfile,
      updateFarmerLand,
      updateFarmerAcres,
      updateFarmerLocation,
      setLanguage,
      markGuideSeen,
      setLastSoilScan,
      setLastLeafScan,
      setExpenses,
      setMarketAdvisory,
      setSelectedCropPlan,
      setMultiCropPlan,
      resetSession,
    ]
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error('useApp must be used inside AppProvider');
  }
  return ctx;
}
