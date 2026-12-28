import React, { useState, useEffect } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TextInput,
  TouchableOpacity, Alert, StatusBar, ActivityIndicator, FlatList, Modal, Platform
} from 'react-native';
import Toast from 'react-native-toast-message';
import { SafeAreaView } from 'react-native-safe-area-context';
import { auth, db } from '../config/firebase';
import { collection, query, where, getDocs, onSnapshot, serverTimestamp } from 'firebase/firestore';
import { registerMovement, createOrder, updateOrderStatus, checkTotalStock } from '../services/logisticsService';
import { ChevronLeft, Container, Save, CheckCircle2, FlaskConical, AlertCircle, Box, Droplet, Building2, Tag, Plus, ClipboardList, Play, CheckSquare, XCircle, ChevronDown, ChevronUp, Printer, Search, PackageOpen, X, Share2 } from 'lucide-react-native';
import AutocompleteInput from '../components/AutocompleteInput';
import OrdersMonthlyList from '../components/OrdersMonthlyList';
import { EQUIVALENCIES_MAP, getBaseLabelName, PRODUCTS_FINAL_LIST, CAJA_BRANDS, BIDON_BRANDS, POTE_BRANDS, POTE_CAPACITIES, RAW_MATERIALS_LIST, getCapacityKeywords, getLabelKeywords, splitSynonyms, formatDisplayName, getRealBatchDisplay } from '../config/constants';
import { canCreateOrders } from '../config/permissions';
import { printOrder, shareOrderWhatsApp } from '../services/printService';

const BIDON_CAPACITIES = ['20', '10', '5', '1'];

const OED_SEARCH_LIST = [
  ...new Set([
    'CLORO 60%',
    'SHOCK',
    'CLORO INSTANTANEO',
    'CLORO 90%',
    'SLOW',
    'CLORO GRANULADO',
    'CLORO 87%',
    'TRIPLE ACCION',
    'CLORO PASTILLAS',
    'DRY CONTROL',
    'OXOFERT +',
    'OXOFERT',
    'PH CONTROL',
    'PERCYDE',
    'SYNERGYCIDE AB',
    ...PRODUCTS_FINAL_LIST,
    ...RAW_MATERIALS_LIST.flatMap(rm => {
      const parts = rm.split(' / ').map(p => p.trim());
      return [parts[0], rm];
    })
  ])
].filter(item => item && item !== 'PERCYDE NF').sort();

const normalizePart = (s) => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toUpperCase();

const doesLotMatchSelection = (lotItemName, searchInput) => {
  if (!lotItemName || !searchInput) return false;
  const lotFullNorm = normalizePart(lotItemName);
  const searchNorm = normalizePart(searchInput);

  // Coincidencia exacta o directa
  if (lotFullNorm === searchNorm) return true;

  // Partes separadas por '/' (usando splitSynonyms para proteger '11/26' y similares)
  const lotParts = splitSynonyms(lotItemName).map(p => normalizePart(p)).filter(p => p.length > 0);
  const searchParts = splitSynonyms(searchInput).map(p => normalizePart(p)).filter(p => p.length > 0);

  // 1. Casos específicos conocidos de envasado directo (PT <-> MP)
  // CLORO 60% / SHOCK
  const isCloro60 = searchParts.some(p => ['CLORO 60%', 'CLORO 60', 'SHOCK', 'CLORO INSTANTANEO', 'DICLOROISOCIANURATO DE SODIO', 'DICLOROISOCIANURATO'].includes(p));
  if (isCloro60) {
    return lotParts.some(p => ['DICLOROISOCIANURATO DE SODIO', 'DICLOROISOCIANURATO', 'SHOCK', 'CLORO 60%', 'CLORO 60', 'CLORO INSTANTANEO'].includes(p));
  }

  // CLORO 90% / SLOW
  const isCloro90 = searchParts.some(p => ['CLORO 90%', 'CLORO 90', 'SLOW', 'CLORO GRANULADO', 'ACIDO TRICLOROISOCIANURICO', 'TRICLOROISOCIANURICO'].includes(p));
  if (isCloro90) {
    return lotParts.some(p => ['ACIDO TRICLOROISOCIANURICO', 'TRICLOROISOCIANURICO', 'CLORO GRANULADO', 'SLOW', 'CLORO 90%', 'CLORO 90'].includes(p));
  }

  // CLORO 87% / TRIPLE ACCION
  const isCloro87 = searchParts.some(p => ['CLORO 87%', 'CLORO 87', 'TRIPLE ACCION', 'CLORO PASTILLAS', 'ACIDO TRICLOROISOCIANURICO PASTILLAS'].includes(p));
  if (isCloro87) {
    return lotParts.some(p => ['ACIDO TRICLOROISOCIANURICO PASTILLAS', 'TRIPLE ACCION', 'CLORO 87%', 'CLORO 87', 'CLORO PASTILLAS'].includes(p));
  }

  // DRY CONTROL / CLORITO DE SODIO
  const isDryControl = searchParts.some(p => ['DRY CONTROL', 'DRY', 'CLORITO DE SODIO', 'CLORITO', 'SERCLOR'].includes(p));
  if (isDryControl) {
    return lotParts.some(p => ['CLORITO DE SODIO', 'CLORITO', 'SERCLOR', 'DRY CONTROL', 'DRY'].includes(p));
  }

  // OXOFERT + / PH CONTROL / ACIDO CLORHIDRICO
  const isHCl = searchParts.some(p => ['OXOFERT +', 'OXOFERT PLUS', 'PH CONTROL', 'ACIDO CLORHIDRICO', 'HCL', 'HCL 19%'].includes(p));
  if (isHCl) {
    return lotParts.some(p => ['ACIDO CLORHIDRICO', 'HCL', 'HCL 19%', 'PH CONTROL', 'OXOFERT +', 'OXOFERT PLUS'].includes(p));
  }

  // PERCYDE / ACIDO PERACETICO
  const isPercyde = searchParts.some(p => ['PERCYDE', 'ACIDO PERACETICO', 'PERACETICO'].includes(p));
  if (isPercyde) {
    return lotParts.some(p => ['ACIDO PERACETICO', 'PERACETICO', 'PERCYDE'].includes(p));
  }

  // OXOFERT / OXOCAT
  const isOxofert = searchParts.some(p => ['OXOFERT', 'OXOCAT', 'GRANEL OX'].includes(p));
  if (isOxofert) {
    return lotParts.some(p => ['OXOFERT', 'OXOCAT', 'GRANEL OX', 'OX'].includes(p));
  }

  // SYNERGYCIDE AB / GLICERINA
  const isGlicerina = searchParts.some(p => ['SYNERGYCIDE AB', 'GLICERINA', 'GLICEROL'].includes(p));
  if (isGlicerina) {
    return lotParts.some(p => ['GLICERINA', 'GLICEROL', 'SYNERGYCIDE AB'].includes(p));
  }

  // 2. Coincidencia exacta término a término entre partes del lote y partes de búsqueda
  if (lotParts.some(lp => searchParts.includes(lp))) {
    return true;
  }

  // 3. Mapeo por EQUIVALENCIES_MAP (coincidencia exacta entre sinónimos oficiales)
  for (const [commercialKey, equivRaw] of Object.entries(EQUIVALENCIES_MAP)) {
    const commNorm = normalizePart(commercialKey);
    const equivParts = splitSynonyms(equivRaw).map(p => normalizePart(p)).filter(p => p.length > 0);
    if (searchParts.includes(commNorm) || equivParts.some(ep => searchParts.includes(ep))) {
      if (lotParts.includes(commNorm) || lotParts.some(lp => equivParts.includes(lp))) {
        return true;
      }
    }
  }

  // 4. Mapeo por RAW_MATERIALS_LIST (coincidencia exacta entre partes de la misma definición)
  for (const rawLine of RAW_MATERIALS_LIST) {
    const rawParts = splitSynonyms(rawLine).map(p => normalizePart(p)).filter(p => p.length > 0);
    const searchMatchesLine = searchParts.some(sp => rawParts.includes(sp));
    if (searchMatchesLine) {
      const lotMatchesLine = lotParts.some(lp => rawParts.includes(lp));
      if (lotMatchesLine) {
        return true;
      }
    }
  }

  return false;
};

export default function DirectPackagingOrderScreen({ route, navigation }) {
  const { companyName } = route.params;
  const [viewMode, setViewMode] = useState('LIST'); // 'LIST' | 'CREATE'

  // ======================================================================
  // ESTADOS DE LA VISTA LISTA
  // ======================================================================
  const [orders, setOrders] = useState([]);
  const [loadingOrders, setLoadingOrders] = useState(true);
  const [selectedOrder, setSelectedOrder] = useState(null);
  const [orderModalVisible, setOrderModalVisible] = useState(false);
  const [processingOrder, setProcessingOrder] = useState(false);
  const [orderSearchQuery, setOrderSearchQuery] = useState('');

  useEffect(() => {
    // Escuchar órdenes de tipo OEM (Orden Envasado Materia Prima)
    const q = query(
      collection(db, "Orders"),
      where("type", "==", "OEM")
    );
    const unsubscribe = onSnapshot(q, (snap) => {
      const data = snap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      data.sort((a, b) => (typeof b.createdAt?.toMillis === 'function' ? b.createdAt.toMillis() : Date.now()) - (typeof a.createdAt?.toMillis === 'function' ? a.createdAt.toMillis() : Date.now()));
      const companyOrders = data.filter(o => o.data?.company === companyName);
      setOrders(companyOrders);
      setLoadingOrders(false);

      setSelectedOrder(prev => {
        if (!prev) return null;
        const updated = companyOrders.find(o => o.id === prev.id);
        if (!updated) {
          setOrderModalVisible(false);
          return null;
        }
        return updated;
      });
    }, (error) => {
      console.error(error);
      setLoadingOrders(false);
    });
    return () => unsubscribe();
  }, [companyName]);

  // ======================================================================
  // ESTADOS DE LA VISTA CREACIÓN
  // ======================================================================
  const [loading, setLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [approvedLots, setApprovedLots] = useState([]);
  const [selectedLot, setSelectedLot] = useState(null);
  const [selectedRawMaterial, setSelectedRawMaterial] = useState('');
  const [commercialName, setCommercialName] = useState('');
  const [expandedGroups, setExpandedGroups] = useState([]);

  const toggleGroup = (itemName) => {
    setExpandedGroups(prev => prev.includes(itemName) ? prev.filter(name => name !== itemName) : [...prev, itemName]);
  };

  const [formData, setFormData] = useState({
    containerType: 'BIDON', // 'BIDON' | 'POTE' | 'CUNETE'
    presentation: '20',
    unitsProduced: '',
    brandBidon: 'H2O',
    brandPote: 'H2O',
    brandCaja: 'H2O CON LOGO',
    useLabelOnCunete: false,
  });

  const [customMaterials, setCustomMaterials] = useState([]);

  useEffect(() => {
    const unsub = onSnapshot(collection(db, "Custom_Materials"), (snapshot) => {
      const mats = [];
      snapshot.forEach(doc => {
        if (doc.data().name) mats.push(doc.data().name);
      });
      setCustomMaterials(mats);
    });
    return () => unsub();
  }, []);

  const mergedMaterialsList = [...new Set([...RAW_MATERIALS_LIST, ...customMaterials])].sort();

  useEffect(() => {
    const fetchApprovedLots = async () => {
      try {
        const companiesToQuery = (companyName === 'H2O' || companyName === 'H2Ocontrol')
          ? ['H2O', 'H2Ocontrol']
          : [companyName];

        const qGranel = query(
          collection(db, "Inventory"),
          where("company", "in", companiesToQuery),
          where("stockType", "==", "GRANEL"),
          where("quantity", ">", 0)
        );
        const qMP = query(
          collection(db, "Inventory"),
          where("company", "==", "STOCK_CENTRAL_MP"),
          where("stockType", "==", "MP"),
          where("quantity", ">", 0)
        );

        const [snapGranel, snapMP] = await Promise.all([getDocs(qGranel), getDocs(qMP)]);
        const pendingStatuses = ['PENDIENTE', 'PENDIENTE_LABORATORIO', 'RECHAZADO'];
        const lots = [...snapGranel.docs, ...snapMP.docs]
          .map(doc => ({ id: doc.id, ...doc.data() }))
          .filter(doc => {
            const qty = Number(doc.quantity) || 0;
            if (qty <= 0) return false;
            const st = (doc.status || '').toUpperCase().trim();
            if (pendingStatuses.includes(st)) return false;
            return true;
          });
        setApprovedLots(lots);
      } catch (error) {
        console.error(error);
        Alert.alert("Error de Conexión", "No se pudieron cargar los lotes liberados.");
      } finally {
        setLoading(false);
      }
    };
    if (viewMode === 'CREATE') {
      fetchApprovedLots();
    }
  }, [companyName, viewMode]);

  useEffect(() => {
    if (selectedLot) {
      const userSelectedPT = (selectedRawMaterial || '').trim().toUpperCase();

      // Si el usuario buscó específicamente DRY CONTROL u OXOFERT + o cualquier PT conocido, preseleccionarlo
      if (userSelectedPT === 'DRY CONTROL') {
        setCommercialName('DRY CONTROL');
        return;
      }
      if (userSelectedPT === 'OXOFERT +' || userSelectedPT === 'OXOFERT PLUS') {
        setCommercialName('OXOFERT +');
        return;
      }
      if (userSelectedPT === 'OXOFERT') {
        setCommercialName('OXOFERT');
        return;
      }
      if (userSelectedPT === 'PH CONTROL') {
        setCommercialName('PH CONTROL');
        return;
      }
      if (PRODUCTS_FINAL_LIST.includes(userSelectedPT)) {
        setCommercialName(userSelectedPT);
        return;
      }

      const madre = (selectedLot.itemName || "").trim().toUpperCase();

      // Asignación inteligente por defecto según el lote
      if (madre.includes('DICLOROISOCIANURATO') || madre.includes('CLORO 60%') || madre.includes('SHOCK')) {
        setCommercialName(userSelectedPT === 'SHOCK' ? 'SHOCK' : 'CLORO 60%');
        setFormData(prev => ({ ...prev, containerType: 'POTE', presentation: '5', brandPote: prev.brandPote || 'H2O' }));
        return;
      }
      if (madre.includes('CLORO GRANULADO') || madre.includes('CLORO 90%') || madre.includes('SLOW')) {
        setCommercialName(userSelectedPT === 'SLOW' ? 'SLOW' : 'CLORO 90%');
        setFormData(prev => ({ ...prev, containerType: 'POTE', presentation: '5', brandPote: prev.brandPote || 'H2O' }));
        return;
      }
      if (madre.includes('TRIPLE ACCION') || madre.includes('CLORO 87%') || madre.includes('PASTILLAS')) {
        setCommercialName(userSelectedPT === 'TRIPLE ACCION' ? 'TRIPLE ACCION' : 'CLORO 87%');
        setFormData(prev => ({ ...prev, containerType: 'POTE', presentation: '5', brandPote: prev.brandPote || 'H2O' }));
        return;
      }
      if (madre.includes('CLORITO') || madre.includes('SERCLOR')) {
        setCommercialName('DRY CONTROL');
        return;
      }
      if (madre.includes('CLORHIDRICO') || madre.includes('HCL')) {
        setCommercialName('OXOFERT +');
        return;
      }
      if (madre.includes('PERACETICO')) {
        setCommercialName('PERCYDE');
        return;
      }

      const madreParts = madre.split("/").map(p => p.trim());
      let matchingCommercial = null;
      for (const [key, equivValue] of Object.entries(EQUIVALENCIES_MAP)) {
        const equiv = equivValue.toUpperCase();
        const equivParts = equiv.split("/").map(p => p.trim());
        if (
          madreParts.some(mp => equivParts.includes(mp)) ||
          equivParts.some(ep => madreParts.includes(ep)) ||
          madre === equiv
        ) {
          matchingCommercial = key;
          break;
        }
      }

      setCommercialName(matchingCommercial || selectedLot.itemName.split(' / ')[0].trim());
    } else {
      setCommercialName('');
    }
  }, [selectedLot, selectedRawMaterial]);

  const getCommercialNameSuggestions = () => {
    if (!selectedLot) return [];
    const madre = (selectedLot.itemName || "").trim().toUpperCase();
    const suggestions = [];

    // Priorizar productos específicos según la MP / Granel del lote
    if (madre.includes('CLORITO') || madre.includes('SERCLOR') || madre.includes('DRY')) {
      suggestions.push('DRY CONTROL');
    }
    if (madre.includes('CLORHIDRICO') || madre.includes('HCL') || madre.includes('OXOFERT') || madre.includes('PH CONTROL')) {
      suggestions.push('OXOFERT +', 'PH CONTROL', 'OXOFERT');
    }
    if (madre.includes('PERACETICO') || madre.includes('PERCYDE')) {
      suggestions.push('PERCYDE');
    }
    if (madre.includes('GLICERINA') || madre.includes('GLICEROL')) {
      suggestions.push('SYNERGYCIDE AB');
    }

    // Si el usuario buscó un PT específico primero, colocarlo arriba
    const userSelectedPT = (selectedRawMaterial || '').trim().toUpperCase();
    if (userSelectedPT && (PRODUCTS_FINAL_LIST.includes(userSelectedPT) || userSelectedPT === 'DRY CONTROL' || userSelectedPT === 'OXOFERT +')) {
      suggestions.unshift(userSelectedPT);
    }

    const madreParts = madre.split("/").map(p => p.trim());
    Object.keys(EQUIVALENCIES_MAP).forEach(key => {
      const equiv = EQUIVALENCIES_MAP[key].toUpperCase();
      const equivParts = equiv.split("/").map(p => p.trim());
      const matches = madreParts.some(mp => equivParts.includes(mp)) ||
        equivParts.some(ep => madreParts.includes(ep)) ||
        madre === equiv;
      if (matches) {
        suggestions.push(key);
      }
    });

    suggestions.push(...PRODUCTS_FINAL_LIST);

    return [...new Set(suggestions)].filter(Boolean);
  };

  const isPote = formData.containerType === 'POTE';
  const isCunete = formData.containerType === 'CUNETE';
  const isSolid = isPote || isCunete;
  const units = Number(formData.unitsProduced) || 0;
  const presentation = isCunete ? 50 : (Number(formData.presentation) || (isPote ? 5 : 20));
  const litersToConsume = units * presentation;
  const remainingLiters = selectedLot ? (selectedLot.quantity - litersToConsume) : 0;
  const isOverdraft = selectedLot && remainingLiters < 0;

  const isContainer = !isSolid && presentation === 1000;
  const canUseBox = !isContainer && !isCunete && (presentation === 5 || presentation === 1);
  const appliesBox = canUseBox && formData.brandCaja !== 'SIN CAJAS';
  let requiredBoxes = 0;
  let boxFormat = '';

  if (canUseBox && presentation === 5) {
    requiredBoxes = Math.ceil(units / 4);
    boxFormat = 'x5';
  } else if (canUseBox && presentation === 1) {
    requiredBoxes = Math.ceil(units / 12);
    boxFormat = 'x1';
  }

  const handleCreateOrder = async () => {
    if (!selectedLot || units <= 0 || !commercialName.trim()) {
      Toast.show({ type: 'error', text1: 'Atención', text2: 'Selecciona un lote, un nombre comercial, y la cantidad.' });
      return;
    }

    try {
      setIsSubmitting(true);

      // Variables de Búsqueda Generalizada (Fuzzy)
      let envaseStock = Infinity;
      let fuzzyEnvase = null;
      let envaseNameLabel = '';

      if (isCunete) {
        // Cuñetes de 50 Kg salen en el mismo envase original de llegada (no consumen envase de insumos)
        envaseStock = Infinity;
        envaseNameLabel = 'Cuñetes 50Kg (Envase Original)';
      } else if (isPote) {
        const poteKeywords = [`${presentation}KG`, `${presentation} KG`, `${presentation}KGS`, `${presentation} KGS`, `${presentation}K`];
        fuzzyEnvase = ['POTE', poteKeywords, formData.brandPote || 'H2O'];
        envaseNameLabel = `Potes ${presentation}Kg`;
        envaseStock = await checkTotalStock('STOCK_CENTRAL_INSUMOS', fuzzyEnvase);
      } else {
        const capacityKeywords = getCapacityKeywords(presentation);
        const bidonBrandKeywords = formData.brandBidon === 'WATERDAY' ? ['WATERDAY', 'WATER DAY'] : formData.brandBidon;
        fuzzyEnvase = ['BIDON', capacityKeywords, bidonBrandKeywords];
        envaseNameLabel = `Bidones ${presentation}L (${formData.brandBidon})`;
        envaseStock = await checkTotalStock('STOCK_CENTRAL_INSUMOS', fuzzyEnvase);
      }

      // CAJAS usan formato multiplicador y litros/kg como fallback
      const boxKeywords = presentation === 5
        ? ['x5', 'X5', 'X 5', 'x4', 'X4', 'X 4', '5L', '5 L', '5KG', '5 KG', '4x5', '4X5', '4x5L', '4X5L', '4 X 5']
        : ['x1', 'X1', 'X 1', 'x12', 'X12', 'X 12', '1L', '1 L', '1KG', '1 KG', '12x1', '12X1', '12x1L', '12X1L', '12 X 1'];
      const fuzzyCaja = appliesBox ? ['CAJA', boxKeywords, formData.brandCaja] : null;

      const baseLabelName = getBaseLabelName(commercialName);
      const labelKeywords = getLabelKeywords(commercialName);
      const capacityKeywordsForLabel = getCapacityKeywords(presentation);
      const fuzzyEtiqueta = ['ETIQUETA', capacityKeywordsForLabel, labelKeywords];
      const shouldUseLabel = !isContainer && (!isCunete || !!formData.useLabelOnCunete);

      if (isContainer) {
        if (units > selectedLot.quantity) {
          setIsSubmitting(false);
          Toast.show({ type: 'error', text1: 'MP Insuficiente', text2: `Disponible: ${selectedLot.quantity.toFixed(2)} Kg/Lts. Solicitado: ${units} Lts.` });
          return;
        }
      } else {
        const cajaStock = appliesBox ? await checkTotalStock('STOCK_CENTRAL_INSUMOS', fuzzyCaja) : Infinity;
        const etiquetaStock = shouldUseLabel ? await checkTotalStock('STOCK_CENTRAL_INSUMOS', fuzzyEtiqueta) : Infinity;

        const maxUnitsGranel = Math.floor(selectedLot.quantity / presentation);

        let maxUnitsCaja = Infinity;
        if (appliesBox && presentation === 5) maxUnitsCaja = cajaStock * 4;
        else if (appliesBox && presentation === 1) maxUnitsCaja = cajaStock * 12;

        const maxPossibleUnits = Math.floor(Math.min(maxUnitsGranel, envaseStock, maxUnitsCaja, etiquetaStock));

        if (units > maxPossibleUnits) {
          setIsSubmitting(false);

          let limitReason = 'la Materia Prima disponible';
          if (!isCunete && maxPossibleUnits === envaseStock) limitReason = `los ${envaseNameLabel} disponibles (${envaseStock})`;
          else if (appliesBox && maxPossibleUnits === maxUnitsCaja) limitReason = `las Cajas disponibles (${cajaStock})`;
          else if (shouldUseLabel && maxPossibleUnits === etiquetaStock) limitReason = `las Etiquetas disponibles (${etiquetaStock})`;

          if (maxPossibleUnits > 0) {
            if (Platform.OS === 'web') {
              const confirm = window.confirm(`Stock Insuficiente (limitado por ${limitReason}). Puedes envasar máximo ${maxPossibleUnits} unidades.\n\n¿Deseas ajustar la orden a esta cantidad?`);
              if (confirm) setFormData({ ...formData, unitsProduced: String(maxPossibleUnits) });
            } else {
              Alert.alert(
                'Stock Insuficiente',
                `Limitado por ${limitReason}.\nPuedes envasar como máximo ${maxPossibleUnits} unidades.\n\n¿Deseas ajustar la orden?`,
                [
                  { text: 'Cancelar', style: 'cancel' },
                  { text: `Ajustar a ${maxPossibleUnits}`, onPress: () => setFormData({ ...formData, unitsProduced: String(maxPossibleUnits) }) }
                ]
              );
            }
          } else {
            let missing = [];
            if (maxUnitsGranel <= 0) missing.push('Materia Prima');
            if (!isCunete && envaseStock <= 0) missing.push(envaseNameLabel);
            if (appliesBox && cajaStock <= 0) missing.push(`Cajas`);
            if (shouldUseLabel && etiquetaStock <= 0) missing.push(`Etiquetas (${baseLabelName})`);

            Toast.show({ type: 'error', text1: 'Stock Insuficiente (0 Unidades)', text2: `Falta stock de: ${missing.join(', ')}` });
          }
          return;
        }
      }
      const rawSourceBatch = selectedLot.batchInternal;
      const realProviderBatch = (selectedLot.loteProveedor || selectedLot.batchProvider || '').trim();
      const batchId = getRealBatchDisplay(rawSourceBatch, realProviderBatch);
      const itemName = selectedLot.itemName?.toUpperCase();
      const currentUser = auth.currentUser?.email || 'Sistema';
      const sourceUnit = selectedLot.unit || (isSolid ? 'Kg' : 'Lts');

      // 1. DEDUCCIÓN AUTOMÁTICA DE LA MATERIA PRIMA
      await registerMovement(currentUser, 'CONSUMO_ENVASADO_DIRECTO', selectedLot.company || companyName, {
        docId: selectedLot.id,
        itemName: itemName,
        quantity: -Math.abs(litersToConsume),
        stockType: selectedLot.stockType || 'MP',
        batchInternal: batchId,
        loteProveedor: realProviderBatch || 'S/D',
        unit: sourceUnit
      });

      if (!isContainer) {
        // 2. DEDUCCIÓN DE ENVASE (BIDONES O POTES; NO APLICA A CUÑETE ORIGINAL)
        if (!isCunete && fuzzyEnvase) {
          await registerMovement(currentUser, 'CONSUMO_INSUMO', 'STOCK_CENTRAL_INSUMOS', {
            itemName: fuzzyEnvase,
            quantity: -Math.abs(units),
            stockType: 'INSUMOS',
            batchInternal: batchId,
            unit: 'Uds'
          });
        }

        // 3. DEDUCCIÓN DE INSUMOS CENTRALES (CAJAS) SI APLICA
        if (appliesBox && requiredBoxes > 0) {
          await registerMovement(currentUser, 'CONSUMO_INSUMO', 'STOCK_CENTRAL_INSUMOS', {
            itemName: fuzzyCaja,
            quantity: -Math.abs(requiredBoxes),
            stockType: 'INSUMOS',
            batchInternal: batchId,
            unit: 'Uds'
          });
        }

        // 4. DEDUCCIÓN DE INSUMOS CENTRALES (ETIQUETAS) SI CORRESPONDE
        if (shouldUseLabel) {
          await registerMovement(currentUser, 'CONSUMO_INSUMO', 'STOCK_CENTRAL_INSUMOS', {
            itemName: fuzzyEtiqueta,
            quantity: -Math.abs(units),
            stockType: 'INSUMOS',
            batchInternal: batchId,
            unit: 'Uds'
          });
        }
      } // fin !isContainer

      const packagedItemName = isContainer
        ? `${commercialName.trim().toUpperCase()} - CONTENEDOR 1000L`
        : isCunete
          ? `${commercialName.trim().toUpperCase()} - CUÑETE 50KG`
          : isPote
            ? `${commercialName.trim().toUpperCase()} - POTE ${presentation}KG`
            : `${commercialName.trim().toUpperCase()} - ${presentation}L`;

      // 5. CREA LA ORDEN EN MÁQUINA DE ESTADOS (Ticket ENVIADO)
      const orderData = {
        itemName: packagedItemName,
        rawMaterialName: itemName,
        commercialName: commercialName.trim().toUpperCase(),
        sourceCompany: selectedLot.company || companyName,
        sourceStockType: selectedLot.stockType || 'MP',
        sourceUnit: sourceUnit,
        quantity: units,
        litersConsumed: litersToConsume,
        presentation: isContainer ? 1000 : presentation,
        containerType: isCunete ? 'CUNETE' : (isPote ? 'POTE' : 'BIDON'),
        brandBidon: isCunete ? 'CUÑETE ORIGINAL' : (isPote ? (formData.brandPote || 'H2O') : formData.brandBidon),
        brandPote: isPote ? (formData.brandPote || 'H2O') : null,
        brandCaja: appliesBox ? formData.brandCaja : null,
        requiredBoxes: appliesBox ? requiredBoxes : 0,
        usesLabel: shouldUseLabel,
        batchInternal: batchId,
        sourceBatchInternal: rawSourceBatch,
        batchProvider: realProviderBatch || 'S/D',
        expiryDate: selectedLot.expiryDate || 'S/V',
        unit: 'Uds',
        company: companyName,
      };

      await createOrder('OEM', orderData, currentUser);

      const containerSummary = isCunete
        ? `${units} Cuñetes 50Kg (${litersToConsume} ${sourceUnit} de MP)`
        : isPote
          ? `${units} Potes ${presentation}Kg (${litersToConsume} ${sourceUnit} de MP)`
          : `${units} Bidones ${presentation}L (${litersToConsume} ${sourceUnit} de MP)`;

      Toast.show({
        type: 'success',
        text1: 'OED Emitida con Éxito',
        text2: `Reservado: ${containerSummary}.`,
        visibilityTime: 4000,
      });

      setViewMode('LIST');
      setSelectedLot(null);
      setSelectedRawMaterial('');
      setCommercialName('');
      setFormData({
        containerType: 'BIDON',
        presentation: '20',
        unitsProduced: '',
        brandBidon: 'H2O',
        brandPote: 'H2O',
        brandCaja: 'H2O CON LOGO',
        useLabelOnCunete: false,
      });
    } catch (error) {
      console.error(error);
      Toast.show({ type: 'error', text1: 'Error del Sistema', text2: 'No se pudo emitir la orden de envasado directo.' });
    } finally {
      setIsSubmitting(false);
    }
  };

  // ======================================================================
  // FUNCIONES DE ESTADO DE ÓRDEN (ACEPTAR / FINALIZAR / RECHAZAR)
  // ======================================================================
  const handleAcceptOrder = async () => {
    if (!selectedOrder) return;
    try {
      setProcessingOrder(true);
      const currentUser = auth.currentUser?.email || 'Sistema';
      await updateOrderStatus(selectedOrder.id, 'EN_PROCESO', currentUser);
      Toast.show({ type: 'info', text1: 'Orden Aceptada', text2: 'El envasado directo ha comenzado.' });
    } catch (error) {
      Toast.show({ type: 'error', text1: 'Error', text2: 'No se pudo aceptar la orden.' });
    } finally {
      setProcessingOrder(false);
    }
  };

  const handleFinalizeOrder = async () => {
    if (!selectedOrder) return;
    try {
      setProcessingOrder(true);
      const currentUser = auth.currentUser?.email || 'Sistema';

      // 1. Finalizar Ticket
      await updateOrderStatus(selectedOrder.id, 'FINALIZADO', currentUser);

      // 2. Inyectar Producto Terminado (FINAL)
      const orderData = selectedOrder.data;
      const finalBatch = getRealBatchDisplay(orderData.batchInternal, orderData.batchProvider);
      await registerMovement(currentUser, 'INGRESO_OE', orderData.company, {
        itemName: orderData.itemName,
        quantity: orderData.quantity,
        stockType: 'FINAL',
        batchInternal: finalBatch,
        unit: orderData.unit,
        status: 'APTO',
        batchProvider: orderData.batchProvider,
        expiryDate: orderData.expiryDate
      });

      Toast.show({ type: 'success', text1: 'Orden Finalizada', text2: 'El producto terminado ha sido ingresado al stock.' });
      setOrderModalVisible(false);
    } catch (error) {
      Toast.show({ type: 'error', text1: 'Error', text2: 'No se pudo finalizar la orden.' });
    } finally {
      setProcessingOrder(false);
    }
  };

  const handleRejectOrder = async () => {
    if (!selectedOrder) return;

    const executeRejection = async () => {
      try {
        setProcessingOrder(true);
        const currentUser = auth.currentUser?.email || 'Sistema';
        const orderData = selectedOrder.data;
        const batchId = orderData.batchInternal;
        const sourceBatchForReturn = orderData.sourceBatchInternal || orderData.batchInternal;
        const isContainer = orderData.presentation === 1000;

        const isPoteOrder = orderData.containerType === 'POTE' || orderData.itemName?.includes('POTE');
        const isCuneteOrder = orderData.containerType === 'CUNETE' || orderData.itemName?.includes('CUÑETE') || orderData.itemName?.includes('CUNETE');
        const isSolidOrder = isPoteOrder || isCuneteOrder;

        // 1. Devolver Líquido / Materia Prima
        await registerMovement(currentUser, 'DEVOLUCION_RECHAZO_OEM', orderData.sourceCompany || (orderData.sourceStockType === 'GRANEL' ? (orderData.company || companyName) : 'STOCK_CENTRAL_MP'), {
          itemName: orderData.rawMaterialName || orderData.commercialName || orderData.itemName.split(' - ')[0],
          quantity: Math.abs(orderData.litersConsumed || (orderData.quantity * (orderData.presentation || (isCuneteOrder ? 50 : 20)))),
          stockType: orderData.sourceStockType || 'MP',
          batchInternal: sourceBatchForReturn,
          batchProvider: orderData.batchProvider || 'S/D',
          expiryDate: orderData.expiryDate || 'S/V',
          status: 'APTO',
          unit: orderData.sourceUnit || (isSolidOrder ? 'Kg' : 'Lts'),
          details: 'OEM Rechazada - Devolución de Materia Prima'
        });

        if (!isContainer) {
          const presentation = orderData.presentation || (isCuneteOrder ? 50 : (isPoteOrder ? 5 : 20));

          if (!isCuneteOrder) {
            if (isPoteOrder) {
              const poteKeywords = [`${presentation}KG`, `${presentation} KG`, `${presentation}KGS`, `${presentation} KGS`, `${presentation}K`];
              const brandPote = orderData.brandPote || orderData.brandBidon || 'H2O';
              const fuzzyPote = ['POTE', poteKeywords, brandPote];
              await registerMovement(currentUser, 'DEVOLUCION_RECHAZO_OEM', 'STOCK_CENTRAL_INSUMOS', {
                itemName: fuzzyPote,
                fallbackName: `POTE ${presentation}KG ${brandPote}`,
                quantity: Math.abs(orderData.quantity),
                stockType: 'INSUMOS',
                batchInternal: batchId,
                unit: 'Uds',
                details: 'OEM Rechazada - Devolución Potes'
              });
            } else {
              const capacityKeywords = getCapacityKeywords(presentation);
              const brandBidon = orderData.brandBidon || 'H2O';
              const bidonBrandKeywords = brandBidon === 'WATERDAY' ? ['WATERDAY', 'WATER DAY'] : brandBidon;
              const fuzzyBidon = ['BIDON', capacityKeywords, bidonBrandKeywords];
              await registerMovement(currentUser, 'DEVOLUCION_RECHAZO_OEM', 'STOCK_CENTRAL_INSUMOS', {
                itemName: fuzzyBidon,
                fallbackName: `BIDON ${presentation}L ${brandBidon}`,
                quantity: Math.abs(orderData.quantity),
                stockType: 'INSUMOS',
                batchInternal: batchId,
                unit: 'Uds',
                details: 'OEM Rechazada - Devolución Bidones'
              });
            }
          }

          const boxFormat = presentation === 5 ? 'x5' : 'x1';
          const boxKeywords = presentation === 5
            ? ['x5', 'X5', 'X 5', 'x4', 'X4', 'X 4', '5L', '5 L', '5KG', '5 KG']
            : ['x1', 'X1', 'X 1', 'x12', 'X12', 'X 12', '1L', '1 L', '1KG', '1 KG'];
          const fuzzyCaja = orderData.brandCaja && orderData.brandCaja !== 'SIN CAJAS' ? ['CAJA', boxKeywords, orderData.brandCaja] : null;

          const commName = (orderData.commercialName || orderData.itemName.split(' - ')[0] || '').trim().toUpperCase();
          const labelKeywords = getLabelKeywords(commName);
          const capacityKeywordsForLabel = getCapacityKeywords(presentation);
          const fuzzyEtiqueta = ['ETIQUETA', capacityKeywordsForLabel, labelKeywords];

          // 3. Devolver Cajas si correspondía
          if (!isCuneteOrder && orderData.requiredBoxes > 0 && fuzzyCaja) {
            await registerMovement(currentUser, 'DEVOLUCION_RECHAZO_OEM', 'STOCK_CENTRAL_INSUMOS', {
              itemName: fuzzyCaja,
              fallbackName: `CAJA ${boxFormat} ${orderData.brandCaja}`,
              quantity: Math.abs(orderData.requiredBoxes),
              stockType: 'INSUMOS',
              batchInternal: batchId,
              unit: 'Uds',
              details: 'OEM Rechazada - Devolución Cajas'
            });
          }

          // 4. Devolver Etiquetas (para cuñete solo si se habían descontado)
          const hadLabels = !isCuneteOrder || orderData.usesLabel === true;
          if (hadLabels) {
            await registerMovement(currentUser, 'DEVOLUCION_RECHAZO_OEM', 'STOCK_CENTRAL_INSUMOS', {
              itemName: fuzzyEtiqueta,
              fallbackName: `ETIQUETA ${presentation}${isSolidOrder ? 'KG' : 'L'} ${commName}`,
              quantity: Math.abs(orderData.quantity),
              stockType: 'INSUMOS',
              batchInternal: batchId,
              unit: 'Uds',
              details: 'OEM Rechazada - Devolución Etiquetas'
            });
          }
        }

        // 5. Actualizar Ticket a RECHAZADO
        await updateOrderStatus(selectedOrder.id, 'RECHAZADO', currentUser);

        Toast.show({
          type: 'info',
          text1: 'OED Rechazada',
          text2: 'Se devolvieron la materia prima y los insumos reservados al stock.'
        });
        setOrderModalVisible(false);
      } catch (error) {
        console.error("Error al rechazar OEM:", error);
        Toast.show({ type: 'error', text1: 'Error', text2: 'No se pudo rechazar la orden de envasado directo.' });
      } finally {
        setProcessingOrder(false);
      }
    };

    if (Platform.OS === 'web') {
      if (window.confirm("¿Estás seguro que deseas rechazar esta orden? La materia prima y los insumos reservados volverán al inventario.")) {
        executeRejection();
      }
    } else {
      Alert.alert(
        "Rechazar OEM",
        "¿Estás seguro que deseas rechazar esta orden? La materia prima y los insumos reservados volverán al inventario.",
        [
          { text: "Cancelar", style: "cancel" },
          { text: "Sí, Rechazar", style: "destructive", onPress: executeRejection }
        ]
      );
    }
  };

  const getStatusColor = (status) => {
    switch (status) {
      case 'ENVIADO': return '#3b82f6';
      case 'EN_PROCESO': return '#f59e0b';
      case 'FINALIZADO': return '#10b981';
      case 'RECHAZADO': return '#64748b';
      default: return '#64748b';
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <StatusBar barStyle="dark-content" />

      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => viewMode === 'CREATE' ? setViewMode('LIST') : (navigation.canGoBack() ? navigation.goBack() : navigation.navigate('Home'))}
          style={styles.backBtn}
        >
          <ChevronLeft color="#0f172a" size={28} />
        </TouchableOpacity>
        <View style={{ alignItems: 'center' }}>
          <Text style={styles.headerTitle}>Envasado Directo (OED)</Text>
          <Text style={styles.headerSub}>{companyName}</Text>
        </View>
        <View style={{ width: 28 }} />
      </View>

      {viewMode === 'LIST' ? (
        <View style={[styles.container, { flex: 1 }]}>
          {canCreateOrders(auth.currentUser?.email) && (
            <TouchableOpacity style={styles.newOrderBtn} onPress={() => setViewMode('CREATE')}>
              <Plus color="#fff" size={20} />
              <Text style={styles.newOrderBtnText}>NUEVA OED</Text>
            </TouchableOpacity>
          )}

          <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', borderRadius: 12, borderWidth: 1, borderColor: '#e2e8f0', paddingHorizontal: 12, marginBottom: 14 }}>
            <Search color="#94a3b8" size={18} />
            <TextInput
              style={{ flex: 1, paddingVertical: 10, paddingHorizontal: 8, fontSize: 14, color: '#0f172a', fontWeight: '600' }}
              placeholder="Buscar OED por producto, lote o estado..."
              placeholderTextColor="#94a3b8"
              value={orderSearchQuery}
              onChangeText={setOrderSearchQuery}
            />
            {orderSearchQuery !== '' && (
              <TouchableOpacity onPress={() => setOrderSearchQuery('')} style={{ padding: 4 }}>
                <X color="#64748b" size={18} />
              </TouchableOpacity>
            )}
          </View>

          {loadingOrders ? (
            <ActivityIndicator color="#3b82f6" style={{ marginTop: 40 }} />
          ) : (
            <OrdersMonthlyList
              orders={orders.filter(item => {
                if (!orderSearchQuery.trim()) return true;
                const q = orderSearchQuery.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
                const d = item.data || {};
                const hay = `${d.itemName || ''} ${d.commercialName || ''} ${d.rawMaterialName || ''} ${d.batchInternal || ''} ${d.batchProvider || ''} ${item.status || ''}`
                  .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
                return hay.includes(q);
              })}
              searchQuery={orderSearchQuery}
              emptyText="No hay órdenes de envasado directo registradas."
              accentColor="#3b82f6"
              renderOrderCard={(item) => (
                <TouchableOpacity
                  style={styles.orderCard}
                  onPress={() => {
                    setSelectedOrder(item);
                    setOrderModalVisible(true);
                  }}
                >
                  <View style={styles.orderCardHeader}>
                    <Text style={styles.orderCardTitle}>{item.data.itemName}</Text>
                    <View style={[styles.statusBadge, { backgroundColor: getStatusColor(item.status) }]}>
                      <Text style={styles.statusText}>{item.status}</Text>
                    </View>
                  </View>
                  <Text style={styles.orderCardSub}>Lote: {getRealBatchDisplay(item.data.batchInternal, item.data.batchProvider)}</Text>
                  <Text style={styles.orderCardSub}>
                    Cantidad: <Text style={{ fontWeight: '700', color: '#0f172a' }}>
                      {item.data.quantity} {
                        (item.data.containerType === 'CUNETE' || (item.data.itemName || '').includes('CUÑETE'))
                          ? `Cuñetes (${item.data.presentation || 50}Kg)`
                          : (item.data.containerType === 'POTE' || (item.data.itemName || '').includes('POTE'))
                            ? `Potes (${item.data.presentation}Kg)`
                            : `Bidones (${item.data.presentation}L)`
                      }
                    </Text>
                  </Text>
                </TouchableOpacity>
              )}
            />
          )}
        </View>
      ) : (
        <ScrollView maximumZoomScale={1} contentContainerStyle={styles.container} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">

          <View style={styles.infoBanner}>
            <View style={styles.iconBox}>
              <Container color="#3b82f6" size={24} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.bannerTitle}>Fraccionamiento y Envasado</Text>
              <Text style={styles.bannerText}>Selecciona el lote de granel (aprobado por calidad) y los insumos utilizados.</Text>
            </View>
          </View>

          {/* 1. SELECCIÓN DE LOTE GRANEL O MATERIA PRIMA */}
          <Text style={styles.sectionTitle}>1. Selección de Materia Prima y Lote</Text>
          <View style={[styles.card, { zIndex: 2000 }]}>
            <Text style={styles.label}>Buscar Materia Prima o Producto Final (PT)</Text>
            <AutocompleteInput
              data={OED_SEARCH_LIST}
              value={selectedRawMaterial}
              onChangeText={(val) => {
                setSelectedRawMaterial(val);
                setSelectedLot(null);
              }}
              placeholder="Ej: CLORO 60%, SHOCK, DRY CONTROL, OXOFERT +"
              icon={<Search color="#94a3b8" size={20} />}
              allowCustom={true}
              containerStyle={{ marginBottom: 20 }}
            />

            {loading ? (
              <ActivityIndicator color="#3b82f6" size="large" style={{ marginVertical: 20 }} />
            ) : !selectedRawMaterial ? (
              <View style={styles.emptyBox}>
                <Search color="#94a3b8" size={32} style={{ marginBottom: 10 }} />
                <Text style={styles.emptyText}>Selecciona una Materia Prima o PT para ver sus lotes disponibles.</Text>
              </View>
            ) : (() => {
              const filteredLots = approvedLots.filter(lot => {
                if (!lot.itemName) return false;
                return doesLotMatchSelection(lot.itemName, selectedRawMaterial);
              });

              if (filteredLots.length === 0) {
                return (
                  <View style={styles.emptyBox}>
                    <AlertCircle color="#94a3b8" size={32} style={{ marginBottom: 10 }} />
                    <Text style={styles.emptyText}>No hay stock disponible para esta Materia Prima.</Text>
                  </View>
                );
              }

              const totalQuantity = filteredLots.reduce((sum, lot) => sum + lot.quantity, 0);

              return (
                <View style={styles.groupContainer}>
                  <View style={styles.groupHeader}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.groupTitle}>Lotes Disponibles</Text>
                      <Text style={styles.groupSub}>Stock Total: {totalQuantity.toFixed(2)} Kg/Lts ({filteredLots.length} Lote/s)</Text>
                    </View>
                  </View>

                  <View style={styles.groupContent}>
                    {filteredLots.map((lot) => (
                      <TouchableOpacity
                        key={lot.id}
                        style={[styles.lotCard, selectedLot?.id === lot.id && styles.lotCardSelected]}
                        onPress={() => setSelectedLot(lot)}
                      >
                        <View style={styles.lotHeader}>
                          <View style={{ flex: 1 }}>
                            <Text style={[styles.lotName, selectedLot?.id === lot.id && styles.lotNameSelected]}>
                              {formatDisplayName(lot.itemName)}
                            </Text>
                          </View>
                          {selectedLot?.id === lot.id && <CheckCircle2 color="#3b82f6" size={20} />}
                        </View>
                        <Text style={styles.lotText}>Lote: {getRealBatchDisplay(lot.batchInternal, lot.loteProveedor || lot.batchProvider)}</Text>
                        <Text style={styles.lotText}>Disponible: {lot.quantity.toFixed(2)} Kg/Lts</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
              );
            })()}
          </View>
          {/* 2. PARÁMETROS DE ENVASADO E INSUMOS */}
          {selectedLot && (
            <>
              <Text style={styles.sectionTitle}>2. Insumos Utilizados</Text>
              <View style={styles.card}>

                <Text style={styles.label}>Nombre Comercial del Producto Final</Text>
                <AutocompleteInput
                  data={getCommercialNameSuggestions()}
                  value={commercialName}
                  onChangeText={setCommercialName}
                  placeholder="Ej: DRY CONTROL, OXOFERT +, ACTION"
                  icon={<Tag color="#94a3b8" size={20} />}
                  allowCustom={true}
                />

                <Text style={styles.label}>Tipo de Envase</Text>
                <View style={styles.chipRow}>
                  <TouchableOpacity
                    style={[styles.chip, (formData.containerType || 'BIDON') === 'BIDON' && styles.chipActive]}
                    onPress={() => setFormData({ ...formData, containerType: 'BIDON', presentation: '20' })}
                  >
                    <Droplet color={(formData.containerType || 'BIDON') === 'BIDON' ? '#fff' : '#64748b'} size={14} style={{ marginRight: 4 }} />
                    <Text style={[styles.chipText, (formData.containerType || 'BIDON') === 'BIDON' && styles.chipTextActive]}>Bidón</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.chip, formData.containerType === 'POTE' && styles.chipActive]}
                    onPress={() => setFormData({ ...formData, containerType: 'POTE', presentation: '5' })}
                  >
                    <PackageOpen color={formData.containerType === 'POTE' ? '#fff' : '#64748b'} size={14} style={{ marginRight: 4 }} />
                    <Text style={[styles.chipText, formData.containerType === 'POTE' && styles.chipTextActive]}>Pote (Cloros / Sólidos)</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.chip, formData.containerType === 'CUNETE' && styles.chipActive]}
                    onPress={() => setFormData({ ...formData, containerType: 'CUNETE', presentation: '50', useLabelOnCunete: false })}
                  >
                    <Container color={formData.containerType === 'CUNETE' ? '#fff' : '#64748b'} size={14} style={{ marginRight: 4 }} />
                    <Text style={[styles.chipText, formData.containerType === 'CUNETE' && styles.chipTextActive]}>Cuñete (50 Kg)</Text>
                  </TouchableOpacity>
                </View>

                {formData.containerType === 'CUNETE' ? (
                  <>
                    <View style={{ backgroundColor: '#eff6ff', borderWidth: 1, borderColor: '#bfdbfe', borderRadius: 12, padding: 12, marginBottom: 14 }}>
                      <Text style={{ fontSize: 13, fontWeight: '800', color: '#1e40af', marginBottom: 4 }}>
                        Cuñete Original de 50 Kg
                      </Text>
                      <Text style={{ fontSize: 12, color: '#334155', lineHeight: 17 }}>
                        El producto sale en el mismo cuñete de 50 Kg en el que llega la materia prima (ej. Shock / Slow). No descuenta bidones, potes ni cajas de insumos.
                      </Text>
                    </View>

                    <Text style={styles.label}>Etiquetas 50 Kg (Opcional)</Text>
                    <View style={styles.chipRow}>
                      <TouchableOpacity
                        style={[styles.chip, !formData.useLabelOnCunete && styles.chipActive]}
                        onPress={() => setFormData({ ...formData, useLabelOnCunete: false })}
                      >
                        <Tag color={!formData.useLabelOnCunete ? '#fff' : '#64748b'} size={14} style={{ marginRight: 4 }} />
                        <Text style={[styles.chipText, !formData.useLabelOnCunete && styles.chipTextActive]}>Sin descontar etiqueta</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.chip, formData.useLabelOnCunete && styles.chipActive]}
                        onPress={() => setFormData({ ...formData, useLabelOnCunete: true })}
                      >
                        <Tag color={formData.useLabelOnCunete ? '#fff' : '#64748b'} size={14} style={{ marginRight: 4 }} />
                        <Text style={[styles.chipText, formData.useLabelOnCunete && styles.chipTextActive]}>Descontar Etiqueta 50Kg</Text>
                      </TouchableOpacity>
                    </View>
                  </>
                ) : formData.containerType === 'POTE' ? (
                  <>
                    <Text style={styles.label}>Capacidad del Pote</Text>
                    <View style={styles.chipRow}>
                      {POTE_CAPACITIES.map(cap => {
                        const cleanPoteCap = cap.replace(/[^0-9]/g, '');
                        const isCapActive = formData.presentation === cleanPoteCap || formData.presentation === cap;
                        return (
                          <TouchableOpacity
                            key={cap}
                            style={[styles.chip, isCapActive && styles.chipActive]}
                            onPress={() => setFormData({ ...formData, presentation: cleanPoteCap })}
                          >
                            <PackageOpen color={isCapActive ? '#fff' : '#64748b'} size={14} style={{ marginRight: 4 }} />
                            <Text style={[styles.chipText, isCapActive && styles.chipTextActive]}>{cap}</Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>

                    <Text style={styles.label}>Marca / Tipo del Pote</Text>
                    <View style={styles.chipRow}>
                      {POTE_BRANDS.map(brand => (
                        <TouchableOpacity
                          key={brand}
                          style={[styles.chip, (formData.brandPote || 'H2O') === brand && styles.chipActive]}
                          onPress={() => setFormData({ ...formData, brandPote: brand })}
                        >
                          <Building2 color={(formData.brandPote || 'H2O') === brand ? '#fff' : '#64748b'} size={14} style={{ marginRight: 4 }} />
                          <Text style={[styles.chipText, (formData.brandPote || 'H2O') === brand && styles.chipTextActive]}>{brand}</Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  </>
                ) : (
                  <>
                    <Text style={styles.label}>Capacidad del Bidón</Text>
                    <View style={styles.chipRow}>
                      {BIDON_CAPACITIES.map(cap => (
                        <TouchableOpacity
                          key={cap}
                          style={[styles.chip, formData.presentation === cap && styles.chipActive]}
                          onPress={() => setFormData({ ...formData, presentation: cap })}
                        >
                          <Droplet color={formData.presentation === cap ? '#fff' : '#64748b'} size={14} style={{ marginRight: 4 }} />
                          <Text style={[styles.chipText, formData.presentation === cap && styles.chipTextActive]}>{cap}L</Text>
                        </TouchableOpacity>
                      ))}
                    </View>

                    <Text style={styles.label}>Marca del Bidón</Text>
                    <View style={styles.chipRow}>
                      {BIDON_BRANDS.map(brand => (
                        <TouchableOpacity
                          key={brand}
                          style={[styles.chip, formData.brandBidon === brand && styles.chipActive]}
                          onPress={() => setFormData({ ...formData, brandBidon: brand })}
                        >
                          <Building2 color={formData.brandBidon === brand ? '#fff' : '#64748b'} size={14} style={{ marginRight: 4 }} />
                          <Text style={[styles.chipText, formData.brandBidon === brand && styles.chipTextActive]}>{brand}</Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  </>
                )}

                <View style={styles.inputGroup}>
                  <Text style={styles.label}>
                    Unidades ({isCunete ? 'Cuñetes de 50Kg' : (isPote ? 'Potes' : 'Bidones')}) a Envasar
                  </Text>
                  <View style={styles.inputWrapper}>
                    <Container color="#94a3b8" size={20} style={styles.inputIcon} />
                    <TextInput
                      style={styles.input}
                      placeholder={isCunete ? "Ej: 10" : "Ej: 160"}
                      keyboardType="numeric"
                      value={formData.unitsProduced}
                      onChangeText={(txt) => setFormData({ ...formData, unitsProduced: txt })}
                    />
                  </View>
                </View>

                {canUseBox && (
                  <>
                    <View style={styles.divider} />
                    <Text style={styles.label}>Marca de las Cajas ({boxFormat})</Text>
                    <View style={styles.chipRow}>
                      {CAJA_BRANDS.map(brand => (
                        <TouchableOpacity
                          key={brand}
                          style={[styles.chip, formData.brandCaja === brand && styles.chipActive]}
                          onPress={() => setFormData({ ...formData, brandCaja: brand })}
                        >
                          <Box color={formData.brandCaja === brand ? '#fff' : '#64748b'} size={14} style={{ marginRight: 4 }} />
                          <Text style={[styles.chipText, formData.brandCaja === brand && styles.chipTextActive]}>{brand}</Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                    {formData.brandCaja !== 'SIN CAJAS' ? (
                      <Text style={styles.calcHelper}>
                        Se descontarán {requiredBoxes} cajas automáticamente.
                      </Text>
                    ) : (
                      <Text style={styles.calcHelper}>
                        Esta orden no utilizará cajas ni descontará stock de cajas.
                      </Text>
                    )}
                  </>
                )}

              </View>

              {/* 3. RESUMEN Y CONFIRMACIÓN */}
              <Text style={styles.sectionTitle}>3. Impacto de Stock</Text>
              <View style={styles.impactCard}>
                <View style={styles.impactRow}>
                  <Text style={styles.impactLabel}>{isSolid ? 'Materia Prima a Consumir:' : 'Granel / MP a Consumir:'}</Text>
                  <Text style={[styles.impactValue, isOverdraft && { color: '#ef4444' }]}>
                    -{litersToConsume} {selectedLot?.unit || (isSolid ? 'Kg' : 'Lts')}
                  </Text>
                </View>
                <View style={styles.impactRow}>
                  <Text style={styles.impactLabel}>Saldo Final en Lote:</Text>
                  <Text style={[styles.impactValue, isOverdraft && { color: '#ef4444' }]}>
                    {remainingLiters.toFixed(2)} {selectedLot?.unit || (isSolid ? 'Kg' : 'Lts')}
                  </Text>
                </View>

                <View style={[styles.divider, { backgroundColor: '#e2e8f0' }]} />

                <View style={styles.impactRow}>
                  <Text style={styles.impactLabel}>Prod. Terminado a Generar:</Text>
                  <Text style={[styles.impactValue, { color: '#10b981' }]}>
                    +{units} {isCunete ? 'Cuñetes' : (isPote ? 'Potes' : 'Bidones')} de {commercialName.toUpperCase() || '...'} {presentation}{isSolid ? 'Kg' : 'L'}
                  </Text>
                </View>
              </View>

              <TouchableOpacity
                style={[styles.submitBtn, (isSubmitting || isOverdraft || units <= 0) && { opacity: 0.5 }]}
                disabled={isSubmitting || isOverdraft || units <= 0}
                onPress={handleCreateOrder}
              >
                {isSubmitting ? <ActivityIndicator color="#fff" size="small" /> : (
                  <>
                    <Play color="#fff" size={24} fill="#fff" />
                    <Text style={styles.submitText}>CONFIRMAR Y EMITIR OED</Text>
                  </>
                )}
              </TouchableOpacity>
            </>
          )}
          <View style={{ height: 50 }} />
        </ScrollView>
      )}

      {/* MODAL DETALLES DE ORDEN */}
      <Modal visible={orderModalVisible} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setOrderModalVisible(false)}>
        <SafeAreaView style={{ flex: 1, backgroundColor: '#f8fafc' }}>
          <View style={styles.header}>
            <TouchableOpacity onPress={() => setOrderModalVisible(false)} style={styles.backBtn}>
              <ChevronLeft color="#0f172a" size={28} />
            </TouchableOpacity>
            <View style={{ alignItems: 'center' }}>
              <Text style={styles.headerTitle}>Detalle de OED</Text>
              <Text style={styles.headerSub}>{getRealBatchDisplay(selectedOrder?.data?.batchInternal, selectedOrder?.data?.batchProvider)}</Text>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <TouchableOpacity onPress={() => selectedOrder && shareOrderWhatsApp(selectedOrder)} style={{ paddingHorizontal: 10, paddingVertical: 8, backgroundColor: '#16a34a', borderRadius: 8, flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <Share2 color="#fff" size={18} />
                <Text style={{ color: '#fff', fontSize: 12, fontWeight: '800' }}>WhatsApp</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => selectedOrder && printOrder(selectedOrder)} style={{ padding: 8, backgroundColor: '#3b82f6', borderRadius: 8 }}>
                <Printer color="#fff" size={20} />
              </TouchableOpacity>
            </View>
          </View>
          <ScrollView maximumZoomScale={1} style={{ flex: 1, padding: 20 }}>
            <View style={styles.card}>
              <Text style={{ fontSize: 20, fontWeight: '900', color: '#0f172a', marginBottom: 5 }}>{selectedOrder?.data?.itemName}</Text>
              <View style={[styles.statusBadge, { alignSelf: 'flex-start', backgroundColor: getStatusColor(selectedOrder?.status), marginBottom: 15 }]}>
                <Text style={styles.statusText}>{selectedOrder?.status}</Text>
              </View>
              <Text style={{ fontSize: 14, color: '#475569', marginBottom: 5 }}>
                Cantidad: <Text style={{ fontWeight: '800', color: '#0f172a' }}>
                  {selectedOrder?.data?.quantity} {
                    (selectedOrder?.data?.containerType === 'CUNETE' || (selectedOrder?.data?.itemName || '').includes('CUÑETE'))
                      ? `Cuñetes (${selectedOrder?.data?.presentation || 50}Kg)`
                      : (selectedOrder?.data?.containerType === 'POTE' || (selectedOrder?.data?.itemName || '').includes('POTE'))
                        ? `Potes (${selectedOrder?.data?.presentation}Kg)`
                        : `Bidones (${selectedOrder?.data?.presentation}L)`
                  }
                </Text>
              </Text>
              <Text style={{ fontSize: 14, color: '#475569', marginBottom: 5 }}>
                MP Consumida: <Text style={{ fontWeight: '800', color: '#0f172a' }}>
                  {selectedOrder?.data?.litersConsumed} {(selectedOrder?.data?.containerType === 'POTE' || selectedOrder?.data?.containerType === 'CUNETE' || (selectedOrder?.data?.itemName || '').includes('POTE') || (selectedOrder?.data?.itemName || '').includes('CUÑETE')) ? 'Kg' : 'Lts'}
                </Text>
              </Text>
              <Text style={{ fontSize: 14, color: '#475569', marginBottom: 15 }}>
                Lote de Origen: <Text style={{ fontWeight: '800', color: '#0f172a' }}>{getRealBatchDisplay(selectedOrder?.data?.batchInternal, selectedOrder?.data?.batchProvider)}</Text>
              </Text>

              <Text style={{ fontSize: 14, fontWeight: '800', color: '#334155', marginBottom: 10, textTransform: 'uppercase' }}>Insumos Reservados</Text>
              <View style={{ backgroundColor: '#f1f5f9', padding: 10, borderRadius: 8, marginBottom: 8 }}>
                <Text style={{ fontSize: 13, fontWeight: '800', color: '#1e293b' }}>
                  {(selectedOrder?.data?.containerType === 'CUNETE' || (selectedOrder?.data?.itemName || '').includes('CUÑETE'))
                    ? `CUÑETE ${selectedOrder?.data?.presentation || 50}KG (Envase original de MP)`
                    : (selectedOrder?.data?.containerType === 'POTE' || (selectedOrder?.data?.itemName || '').includes('POTE'))
                      ? `POTE ${selectedOrder?.data?.presentation}KG ${selectedOrder?.data?.brandPote || selectedOrder?.data?.brandBidon || 'H2O'}`
                      : `BIDON ${selectedOrder?.data?.presentation}L ${selectedOrder?.data?.brandBidon || 'H2O'}`}
                </Text>
                <Text style={{ fontSize: 12, color: '#64748b' }}>
                  {(selectedOrder?.data?.containerType === 'CUNETE' || (selectedOrder?.data?.itemName || '').includes('CUÑETE'))
                    ? (selectedOrder?.data?.usesLabel ? `Envase original (Sin consumo) + ${selectedOrder?.data?.quantity} Etiquetas 50Kg` : 'Envase original (Sin descuento de insumos)')
                    : `Consumo: ${selectedOrder?.data?.quantity} Uds`}
                </Text>
              </View>
              {selectedOrder?.data?.requiredBoxes > 0 && (
                <View style={{ backgroundColor: '#f1f5f9', padding: 10, borderRadius: 8, marginBottom: 8 }}>
                  <Text style={{ fontSize: 13, fontWeight: '800', color: '#1e293b' }}>CAJA {selectedOrder?.data?.brandCaja}</Text>
                  <Text style={{ fontSize: 12, color: '#64748b' }}>Consumo: {selectedOrder?.data?.requiredBoxes} Uds</Text>
                </View>
              )}
            </View>

            {selectedOrder?.status === 'ENVIADO' && (
              <TouchableOpacity style={[styles.mainButton, { backgroundColor: '#f59e0b' }]} onPress={handleAcceptOrder} disabled={processingOrder}>
                {processingOrder ? <ActivityIndicator color="#fff" /> : (
                  <>
                    <CheckSquare color="#fff" size={20} />
                    <Text style={styles.submitText}>Aceptar Orden (Iniciar)</Text>
                  </>
                )}
              </TouchableOpacity>
            )}

            {selectedOrder?.status === 'EN_PROCESO' && (
              <TouchableOpacity style={[styles.mainButton, { backgroundColor: '#10b981' }]} onPress={handleFinalizeOrder} disabled={processingOrder}>
                {processingOrder ? <ActivityIndicator color="#fff" /> : (
                  <>
                    <CheckCircle2 color="#fff" size={20} />
                    <Text style={styles.submitText}>Finalizar (Terminado a Stock)</Text>
                  </>
                )}
              </TouchableOpacity>
            )}

            {(selectedOrder?.status === 'ENVIADO' || selectedOrder?.status === 'EN_PROCESO') && (
              <TouchableOpacity
                style={[styles.mainButton, { backgroundColor: '#fee2e2', borderWidth: 1, borderColor: '#ef4444', marginTop: 12 }]}
                onPress={handleRejectOrder}
                disabled={processingOrder}
              >
                {processingOrder ? <ActivityIndicator color="#ef4444" /> : (
                  <>
                    <XCircle color="#ef4444" size={20} />
                    <Text style={[styles.submitText, { color: '#ef4444' }]}>Rechazar Orden (Devolver Insumos y MP)</Text>
                  </>
                )}
              </TouchableOpacity>
            )}

            <View style={{ height: 40 }} />
          </ScrollView>
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#f8fafc' },
  header: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    paddingHorizontal: 20, paddingVertical: 15, backgroundColor: '#fff',
    borderBottomWidth: 1, borderBottomColor: '#e2e8f0', elevation: 2
  },
  backBtn: { padding: 5 },
  headerTitle: { fontSize: 18, fontWeight: '900', color: '#0f172a' },
  headerSub: { fontSize: 11, color: '#64748b', textTransform: 'uppercase', letterSpacing: 0.5, fontWeight: '700' },

  container: { padding: 20 },
  sectionTitle: { fontSize: 13, fontWeight: '800', color: '#334155', marginBottom: 12, marginLeft: 5, textTransform: 'uppercase', letterSpacing: 0.5 },

  newOrderBtn: { backgroundColor: '#0f172a', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', padding: 15, borderRadius: 14, marginBottom: 25 },
  newOrderBtnText: { color: '#fff', fontWeight: '800', fontSize: 15, marginLeft: 8, letterSpacing: 0.5 },

  orderCard: { backgroundColor: '#fff', padding: 18, borderRadius: 16, marginBottom: 12, borderWidth: 1, borderColor: '#e2e8f0', elevation: 1 },
  orderCardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 8 },
  orderCardTitle: { fontSize: 16, fontWeight: '900', color: '#1e293b', flex: 1, marginRight: 10 },
  statusBadge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 },
  statusText: { color: '#fff', fontSize: 10, fontWeight: '900', textTransform: 'uppercase', letterSpacing: 0.5 },
  orderCardSub: { fontSize: 12, color: '#64748b', marginBottom: 4 },

  infoBanner: { flexDirection: 'row', backgroundColor: '#eff6ff', padding: 15, borderRadius: 16, marginBottom: 25, borderWidth: 1, borderColor: '#bfdbfe', alignItems: 'center' },
  iconBox: { backgroundColor: '#fff', padding: 10, borderRadius: 12, marginRight: 15, shadowColor: '#3b82f6', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.1, shadowRadius: 4, elevation: 2 },
  bannerTitle: { fontSize: 15, fontWeight: '800', color: '#1e3a8a', marginBottom: 4 },
  bannerText: { fontSize: 12, color: '#3b82f6', lineHeight: 18, fontWeight: '500' },

  card: { backgroundColor: '#fff', padding: 20, borderRadius: 20, marginBottom: 25, borderWidth: 1, borderColor: '#e2e8f0', elevation: 1 },
  label: { fontSize: 11, fontWeight: '800', color: '#64748b', marginBottom: 8, marginTop: 10, textTransform: 'uppercase', letterSpacing: 0.5 },

  emptyBox: { alignItems: 'center', padding: 20, paddingVertical: 50 },
  emptyText: { color: '#64748b', textAlign: 'center', fontWeight: '500', marginTop: 15 },

  lotCard: { backgroundColor: '#f8fafc', borderWidth: 2, borderColor: '#e2e8f0', borderRadius: 16, padding: 15, marginBottom: 10 },
  lotCardSelected: { borderColor: '#3b82f6', backgroundColor: '#eff6ff' },
  lotHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 5 },
  lotName: { fontSize: 15, fontWeight: '800', color: '#334155' },
  lotNameSelected: { color: '#1e3a8a' },
  lotText: { fontSize: 12, color: '#64748b', fontWeight: '600', marginBottom: 2 },

  groupContainer: { marginBottom: 12, backgroundColor: '#fff', borderRadius: 16, borderWidth: 1, borderColor: '#e2e8f0', overflow: 'hidden' },
  groupHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 15, backgroundColor: '#f8fafc' },
  groupTitle: { fontSize: 16, fontWeight: '800', color: '#1e293b', marginBottom: 2 },
  groupSub: { fontSize: 12, color: '#64748b', fontWeight: '600' },
  groupContent: { padding: 15, backgroundColor: '#fff', borderTopWidth: 1, borderTopColor: '#f1f5f9' },

  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 15 },
  chip: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#f1f5f9', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 20, borderWidth: 1, borderColor: '#e2e8f0' },
  chipActive: { backgroundColor: '#0f172a', borderColor: '#0f172a' },
  chipText: { fontSize: 12, fontWeight: '700', color: '#64748b' },
  chipTextActive: { color: '#fff' },

  inputGroup: { marginTop: 10 },
  inputWrapper: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#f8fafc', borderRadius: 12, borderWidth: 1, borderColor: '#e2e8f0', paddingHorizontal: 15 },
  inputIcon: { marginRight: 10 },
  input: { flex: 1, paddingVertical: 14, color: '#0f172a', fontSize: 16, fontWeight: '600' },

  divider: { height: 1, backgroundColor: '#f1f5f9', marginVertical: 15 },
  calcHelper: { fontSize: 12, color: '#10b981', fontWeight: '700', fontStyle: 'italic' },

  impactCard: { backgroundColor: '#f8fafc', padding: 20, borderRadius: 20, marginBottom: 25, borderWidth: 1, borderColor: '#e2e8f0' },
  impactRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 8 },
  impactLabel: { fontSize: 13, color: '#64748b', fontWeight: '700' },
  impactValue: { fontSize: 14, fontWeight: '800', color: '#334155' },

  submitBtn: { backgroundColor: '#10b981', flexDirection: 'row', padding: 18, borderRadius: 16, justifyContent: 'center', alignItems: 'center', elevation: 4 },
  submitText: { color: '#fff', fontSize: 16, fontWeight: '900', letterSpacing: 1, marginLeft: 10 },
  mainButton: { backgroundColor: '#10b981', flexDirection: 'row', justifyContent: 'center', alignItems: 'center', padding: 18, borderRadius: 14, marginTop: 20, gap: 10, elevation: 4 },
});