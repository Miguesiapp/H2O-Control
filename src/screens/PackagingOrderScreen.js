import React, { useState, useEffect } from 'react';
import { 
  View, Text, StyleSheet, ScrollView, TextInput, 
  TouchableOpacity, Alert, StatusBar, ActivityIndicator, FlatList, Modal, Linking, Platform
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { auth, db } from '../config/firebase';
import { collection, query, where, getDocs, onSnapshot, serverTimestamp, doc, updateDoc, addDoc, increment } from 'firebase/firestore';
import { registerMovement, createOrder, updateOrderStatus, checkTotalStock, matchesFuzzyItem } from '../services/logisticsService'; 
import { ChevronLeft, Container, Save, CheckCircle2, FlaskConical, AlertCircle, Box, Droplet, Building2, Tag, Plus, ClipboardList, Play, CheckSquare, XCircle, ChevronDown, ChevronUp, Printer, ShieldAlert, FileText, X, Search, Share2 } from 'lucide-react-native';
import AutocompleteInput from '../components/AutocompleteInput';
import OrdersMonthlyList from '../components/OrdersMonthlyList';
import { EQUIVALENCIES_MAP, getBaseLabelName, PRODUCTS_FINAL_LIST, CAJA_BRANDS, BIDON_BRANDS, getCommercialNamesForGranel, getCapacityKeywords, getLabelKeywords, splitSynonyms, formatDisplayName } from '../config/constants';
import { canCreateOrders, canChangeStatus } from '../config/permissions';
import { printOrder, shareOrderWhatsApp } from '../services/printService';
import Toast from 'react-native-toast-message';

const BIDON_CAPACITIES = ['1000', '20', '10', '5', '1'];
const BIDON_LABELS = { '1000': '1000L (Contenedor)', '20': '20L', '10': '10L', '5': '5L', '1': '1L' };

export default function PackagingOrderScreen({ route, navigation }) {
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
  const [eigDocs, setEigDocs] = useState([]);
  const [eigModalDoc, setEigModalDoc] = useState(null);
  const [partialModalVisible, setPartialModalVisible] = useState(false);
  const [partialQtyInput, setPartialQtyInput] = useState('');
  const [orderSearchQuery, setOrderSearchQuery] = useState('');

  useEffect(() => {
    // Escuchar órdenes de tipo OE
    const q = query(
      collection(db, "Orders"),
      where("type", "==", "OE")
    );
    const unsubscribe = onSnapshot(q, (snap) => {
      const data = snap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      data.sort((a, b) => (typeof b.createdAt?.toMillis === 'function' ? b.createdAt.toMillis() : Date.now()) - (typeof a.createdAt?.toMillis === 'function' ? a.createdAt.toMillis() : Date.now()));
      const companyOrders = data.filter(o => o.data?.company === companyName);
      setOrders(companyOrders);
      setLoadingOrders(false);
      
      // Actualizar modal de OE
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

  useEffect(() => {
    const unsub = onSnapshot(
      query(collection(db, 'EIG_Documents')),
      (snap) => setEigDocs(snap.docs.map(d => ({ id: d.id, ...d.data() })))
    );
    return () => unsub();
  }, []);

  // ======================================================================
  // ESTADOS DE LA VISTA CREACIÓN
  // ======================================================================
  const [loading, setLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [approvedLots, setApprovedLots] = useState([]);
  const [selectedLot, setSelectedLot] = useState(null);
  const [commercialName, setCommercialName] = useState('');
  const [expandedGroups, setExpandedGroups] = useState([]);
  
  const toggleGroup = (itemName) => {
    setExpandedGroups(prev => prev.includes(itemName) ? prev.filter(name => name !== itemName) : [...prev, itemName]);
  };
  
  const [formData, setFormData] = useState({
    presentation: '20', 
    unitsProduced: '',  
    brandBidon: 'H2O',
    brandCaja: 'H2O CON LOGO', 
    clientName: '',
    clientLot: '',
  });

  useEffect(() => {
    const fetchApprovedLots = async () => {
      try {
        const companiesToQuery = (companyName === 'H2O' || companyName === 'H2Ocontrol')
          ? ['H2O', 'H2Ocontrol']
          : [companyName];

        const q = query(
          collection(db, "Inventory"),
          where("company", "in", companiesToQuery),
          where("stockType", "==", "GRANEL")
        );
        const querySnapshot = await getDocs(q);
        const pendingStatuses = ['PENDIENTE', 'PENDIENTE_LABORATORIO', 'RECHAZADO'];
        const lots = querySnapshot.docs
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
        Toast.show({ type: 'error', text1: 'Error de Conexión', text2: 'No se pudieron cargar los lotes liberados.' });
      } finally {
        setLoading(false);
      }
    };
    if (viewMode === 'CREATE') {
      fetchApprovedLots();
    }
  }, [companyName, viewMode]);

  useEffect(() => {
    // Si cambia el PT, limpiamos el lote seleccionado porque podría no corresponder
    setSelectedLot(null);
  }, [commercialName]);

  const mappedGranelStr = commercialName ? (EQUIVALENCIES_MAP[commercialName.trim().toUpperCase()] || commercialName.trim().toUpperCase()) : '';
  const normalizePart = (s) => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toUpperCase().replace(/\s+/g, ' ');
  const cleanStr = (s) => (s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/^GRANEL\s+/i, '')
    .replace(/[^A-Z0-9]/g, '');

  const rawCandidates = commercialName ? [
    commercialName,
    mappedGranelStr,
    ...splitSynonyms(mappedGranelStr),
    ...splitSynonyms(commercialName)
  ] : [];

  const synParts = [...new Set(rawCandidates.map(s => normalizePart(s).replace(/^GRANEL\s+/i, '')).filter(Boolean))];
  const synCleanList = [...new Set(rawCandidates.map(s => cleanStr(s)).filter(Boolean))];

  // Filtrado robusto para emparejar lotes aprobados con el producto comercial seleccionado
  const filteredApprovedLots = commercialName ? approvedLots.filter(l => {
    if (!l.itemName) return false;
    const lotNameNorm = normalizePart(l.itemName);
    const lotParts = splitSynonyms(l.itemName).map(p => normalizePart(p).replace(/^GRANEL\s+/i, ''));
    const lotCleanParts = splitSynonyms(l.itemName).map(p => cleanStr(p));
    const lotCleanFull = cleanStr(l.itemName);

    // Guardas de seguridad para evitar confusiones entre productos similares:
    // 1. Distinguir BERN / FM02 vs BASEL / (BBS-FM00)
    const searchIsBasel = synParts.some(p => p.includes('BASEL') || p.includes('FM00')) && !synParts.some(p => p.includes('BERN') || p.includes('FM02'));
    const lotIsBern = lotParts.some(p => p.includes('BERN') || p.includes('FM02') || p.includes('FM 02')) || lotCleanFull.includes('FM02') || lotCleanFull.includes('BERN');
    if (searchIsBasel && lotIsBern) return false;

    // 2. Distinguir BASEL común vs BASEL NF
    const searchHasNF = synParts.some(p => p.includes('NF'));
    const lotHasNF = lotParts.some(p => p.includes('NF')) || lotCleanFull.includes('NF');
    if (!searchHasNF && lotHasNF) return false;
    if (searchHasNF && !lotHasNF) return false;

    // 3. Distinguir ZURICH NUEVA FORMULA (11/26) vs ZURICH regular o SQ01
    const searchIsZurichNF1126 = synParts.some(p => p.includes('11/26') || p.includes('1126') || p.includes('NUEVA FORMULA'));
    const lotIsZurichNF1126 = lotParts.some(p => p.includes('11/26') || p.includes('NUEVA FORMULA')) || lotCleanFull.includes('1126') || lotCleanFull.includes('NUEVAFORMULA');
    if (searchIsZurichNF1126 && !lotIsZurichNF1126) return false;
    if (!searchIsZurichNF1126 && lotIsZurichNF1126) return false;

    // Coincidencia directa por nombre normalizado o por partes
    const directMatch = synParts.some(syn => {
      return lotNameNorm === syn || 
             lotNameNorm.replace(/^GRANEL\s+/i, '') === syn || 
             lotParts.includes(syn);
    });
    if (directMatch) return true;

    // Coincidencia por string limpio (eliminando símbolos '/', '-', '(', ')' y espacios)
    const cleanMatch = synCleanList.some(synClean => {
      return (synClean && lotCleanFull === synClean) ||
             (synClean && lotCleanParts.includes(synClean)) ||
             (synClean && synClean.length >= 5 && lotCleanFull.includes(synClean)) ||
             (lotCleanFull && lotCleanFull.length >= 5 && synClean.includes(lotCleanFull));
    });
    return cleanMatch;
  }) : [];

  const units = Number(formData.unitsProduced) || 0;
  const presentation = Number(formData.presentation);
  const isContainer = formData.presentation === '1000';
  // Para contenedor: 'units' es directamente en Lts. Para bidones: units * presentacion
  const litersToConsume = isContainer ? units : units * presentation;
  const remainingLiters = selectedLot ? (selectedLot.quantity - litersToConsume) : 0;
  const isOverdraft = selectedLot && remainingLiters < 0;

  // Cajas solo aplican para bidones de 5L y 1L (nunca para contenedor)
  const canUseBox = !isContainer && (presentation === 5 || presentation === 1);
  const appliesBox = canUseBox && formData.brandCaja !== 'SIN CAJAS';
  let requiredBoxes = 0;
  let boxFormat = '';
  
  if (presentation === 5) {
    requiredBoxes = Math.ceil(units / 4);
    boxFormat = 'x5';
  } else if (presentation === 1) {
    requiredBoxes = Math.ceil(units / 12);
    boxFormat = 'x1';
  }

  const handleCreateOrder = async () => {
    if (!selectedLot || units <= 0 || !commercialName.trim()) {
      Toast.show({ type: 'error', text1: 'Atención', text2: 'Selecciona un lote, un nombre comercial, y la cantidad.' });
      return;
    }
    setIsSubmitting(true);

    try {
      const currentUser = auth.currentUser?.email || 'Sistema';
      const batchId = selectedLot.batchInternal; 
      const itemName = selectedLot.itemName?.toUpperCase();

      // Variables de Búsqueda Generalizada (Fuzzy) para usarse después en la deducción
      // BIDONES Y ETIQUETAS usan litros o cc con variantes
      const capacityKeywords = getCapacityKeywords(presentation);
      const bidonBrandKeywords = formData.brandBidon === 'WATERDAY' ? ['WATERDAY', 'WATER DAY'] : formData.brandBidon;
      const fuzzyBidon = ['BIDON', capacityKeywords, bidonBrandKeywords];
      
      // CAJAS usan formato multiplicador y litros como fallback
      const boxKeywords = presentation === 5
        ? ['x5', 'X5', 'X 5', 'x4', 'X4', 'X 4', '5L', '5 L', '4x5', '4X5', '4x5L', '4X5L', '4 X 5']
        : ['x1', 'X1', 'X 1', 'x12', 'X12', 'X 12', '1L', '1 L', '12x1', '12X1', '12x1L', '12X1L', '12 X 1'];
      const actuallyUsesBox = appliesBox;
      const fuzzyCaja = actuallyUsesBox ? ['CAJA', boxKeywords, formData.brandCaja] : null;

      const baseLabelName = getBaseLabelName(commercialName);
      const labelKeywords = getLabelKeywords(commercialName);
      const fuzzyEtiqueta = ['ETIQUETA', capacityKeywords, labelKeywords];

      if (isContainer) {
        // === MODO CONTENEDOR: sin bidones, cajas ni etiquetas ===
        // Solo se verifica el granel disponible
        if (units > selectedLot.quantity) {
          setIsSubmitting(false);
          Toast.show({ type: 'error', text1: 'Granel Insuficiente', text2: `Disponible: ${selectedLot.quantity.toFixed(2)} Lts. Solicitado: ${units} Lts.` });
          return;
        }
      } else {
        // === MODO BIDÓN: verificar insumos (Búsqueda Generalizada / Fuzzy) ===
        // 0. VERIFICACIÓN Y CÁLCULO DE ÓRDENES PARCIALES
        
        const bidonStock = await checkTotalStock('STOCK_CENTRAL_INSUMOS', fuzzyBidon);
        const cajaStock = actuallyUsesBox ? await checkTotalStock('STOCK_CENTRAL_INSUMOS', fuzzyCaja) : Infinity;
        const etiquetaStock = await checkTotalStock('STOCK_CENTRAL_INSUMOS', fuzzyEtiqueta);

        const maxUnitsGranel = Math.floor(selectedLot.quantity / presentation);
        let maxUnitsCaja = Infinity;
        if (presentation === 5) maxUnitsCaja = cajaStock * 4;
        else if (presentation === 1) maxUnitsCaja = cajaStock * 12;
        const maxPossibleUnits = Math.floor(Math.min(maxUnitsGranel, bidonStock, maxUnitsCaja, etiquetaStock));

        if (units > maxPossibleUnits) {
          setIsSubmitting(false);
          let limitReason = 'el Granel disponible';
          if (maxPossibleUnits === bidonStock) limitReason = `los Bidones disponibles (${bidonStock})`;
          else if (maxPossibleUnits === maxUnitsCaja) limitReason = `las Cajas disponibles (${cajaStock})`;
          else if (maxPossibleUnits === etiquetaStock) limitReason = `las Etiquetas disponibles (${etiquetaStock})`;
          
          if (maxPossibleUnits > 0) {
            if (Platform.OS === 'web') {
              const confirm = window.confirm(`Stock Insuficiente (limitado por ${limitReason}). Puedes envasar máximo ${maxPossibleUnits} unidades.\n\n¿Deseas ajustar la orden a esta cantidad?`);
              if (confirm) setFormData({...formData, unitsProduced: String(maxPossibleUnits)});
            } else {
              Alert.alert(
                'Stock Insuficiente',
                `Limitado por ${limitReason}.\nPuedes envasar como máximo ${maxPossibleUnits} unidades.\n\n¿Deseas ajustar la orden?`,
                [
                  { text: 'Cancelar', style: 'cancel' },
                  { text: `Ajustar a ${maxPossibleUnits}`, onPress: () => setFormData({...formData, unitsProduced: String(maxPossibleUnits)}) }
                ]
              );
            }
          } else {
            let missing = [];
            if (maxUnitsGranel <= 0) missing.push('Granel');
            if (bidonStock <= 0) missing.push('Bidones');
            if (actuallyUsesBox && cajaStock <= 0) missing.push('Cajas');
            if (etiquetaStock <= 0) missing.push(`Etiquetas (${baseLabelName})`);
            Toast.show({ type: 'error', text1: 'Stock Insuficiente (0 Unidades)', text2: `Falta stock de: ${missing.join(', ')}` });
          }
          return;
        }
        // Guardar para uso posterior
        setIsSubmitting(true); // mantener activo
      }

      // 1. DEDUCCIÓN AUTOMÁTICA DEL LÍQUIDO A GRANEL
      await registerMovement(currentUser, 'CONSUMO_ENVASADO', selectedLot.company || companyName, {
          docId: selectedLot.id,
          itemName: itemName,
          quantity: -Math.abs(litersToConsume), 
          stockType: 'GRANEL',
          batchInternal: batchId,
          unit: 'Lts',
          clientName: formData.clientName.trim(),
          clientLot: formData.clientLot.trim()
      });

      if (!isContainer) {

        // 2. DEDUCCIÓN DE INSUMOS CENTRALES (BIDONES) - Búsqueda Generalizada FIFO
        await registerMovement(currentUser, 'CONSUMO_ENVASADO_BIDON', 'STOCK_CENTRAL_INSUMOS', {
            itemName: fuzzyBidon,
            quantity: -Math.abs(units),
            stockType: 'INSUMOS',
            batchInternal: batchId,
            unit: 'Uds'
        });

        // 3. DEDUCCIÓN DE INSUMOS CENTRALES (CAJAS) - Búsqueda Generalizada FIFO si aplica
        if (actuallyUsesBox && requiredBoxes > 0) {
          await registerMovement(currentUser, 'CONSUMO_ENVASADO_CAJA', 'STOCK_CENTRAL_INSUMOS', {
              itemName: fuzzyCaja,
              quantity: -Math.abs(requiredBoxes),
              stockType: 'INSUMOS',
              batchInternal: batchId,
              unit: 'Uds'
          });
        }

        // 4. DEDUCCIÓN DE INSUMOS CENTRALES (ETIQUETAS) - Búsqueda Generalizada FIFO
        await registerMovement(currentUser, 'CONSUMO_INSUMO', 'STOCK_CENTRAL_INSUMOS', {
            itemName: fuzzyEtiqueta,
            quantity: -Math.abs(units),
            stockType: 'INSUMOS',
            batchInternal: batchId,
            unit: 'Uds'
        });
      } // fin !isContainer

      // Nombre del producto final envasado
      const packagedItemName = isContainer
        ? `${commercialName.trim().toUpperCase()} - CONTENEDOR 1000L`
        : `${commercialName.trim().toUpperCase()} - ${presentation}L`;

      // 4. CREA LA ORDEN EN MÁQUINA DE ESTADOS (Ticket ENVIADO)
      const orderData = {
        itemName: packagedItemName,
        granelItemName: itemName,
        granelDocId: selectedLot.id,
        quantity: isContainer ? litersToConsume : units,
        litersConsumed: litersToConsume,
        presentation: isContainer ? 1000 : presentation,
        brandBidon: isContainer ? 'CONTENEDOR' : formData.brandBidon,
        brandCaja: appliesBox && actuallyUsesBox ? formData.brandCaja : 'SIN CAJAS',
        requiredBoxes: actuallyUsesBox ? requiredBoxes : 0,
        batchInternal: batchId,
        batchProvider: selectedLot.batchProvider || 'S/D',
        expiryDate: selectedLot.expiryDate || 'S/V',
        company: companyName,
        unit: isContainer ? 'Lts' : 'Uds',
        clientName: formData.clientName.trim(),
        clientLot: formData.clientLot.trim(),
        commercialName: commercialName.trim()
      };

      await createOrder('OE', orderData, currentUser);

      Toast.show({
        type: 'success',
        text1: 'OE Emitida con Éxito',
        text2: `Se reservaron ${litersToConsume} Lts de Granel.`
      });

      setViewMode('LIST');
      setSelectedLot(null);
      setCommercialName('');
      setFormData({
        presentation: '20', 
        unitsProduced: '',  
        brandBidon: 'H2O',
        brandCaja: 'H2O CON LOGO', 
        clientName: '',
        clientLot: '',
      });
    } catch (error) {
      console.error(error);
      Toast.show({ type: 'error', text1: 'Error del Sistema', text2: 'No se pudo emitir la orden.' });
    } finally {
      setIsSubmitting(false);
    }
  };

  // ======================================================================
  // FUNCIONES DE ESTADO DE ÓRDEN (ACEPTAR / FINALIZAR)
  // ======================================================================
  const handleAcceptOrder = async () => {
    if (!selectedOrder) return;
    try {
      setProcessingOrder(true);
      const currentUser = auth.currentUser?.email || 'Sistema';
      await updateOrderStatus(selectedOrder.id, 'EN_PROCESO', currentUser);
      Toast.show({ type: 'info', text1: 'Orden Aceptada', text2: 'El envasado ha comenzado.' });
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
      const orderData = selectedOrder.data;
      
      // Si ya hay cantidad parcialmente confirmada, solo procesar el remanente
      const totalQty = orderData.quantity || 0;
      const totalLts = orderData.litersConsumed || 0;
      const alreadyConfirmedQty = orderData.confirmedQty || 0;
      const alreadyConfirmedLts = orderData.confirmedLts || 0;
      const remainingQty = totalQty - alreadyConfirmedQty;
      const remainingLts = totalLts - alreadyConfirmedLts;

      // 1. Finalizar Ticket
      await updateOrderStatus(selectedOrder.id, 'FINALIZADO', currentUser);

      // 2. Solo inyectar el remanente (si ya se confirmó todo parcialmente, no suma de nuevo)
      if (remainingQty > 0) {
        await registerMovement(currentUser, 'INGRESO_OE', orderData.company, {
            itemName: orderData.itemName,
            quantity: remainingQty,
            stockType: 'FINAL',
            batchInternal: orderData.batchInternal,
            unit: orderData.unit,
            status: 'APTO',
            batchProvider: orderData.batchProvider,
            expiryDate: orderData.expiryDate
        });
      }

      Toast.show({ type: 'success', text1: 'Orden Finalizada', text2: `+${remainingQty > 0 ? remainingQty : totalQty} unidades a stock de PT.` });
      setOrderModalVisible(false);
    } catch (error) {
      Toast.show({ type: 'error', text1: 'Error', text2: 'No se pudo finalizar la orden.' });
    } finally {
      setProcessingOrder(false);
    }
  };

  const handlePartialConfirm = async () => {
    if (!selectedOrder) return;
    const partialQty = Number(partialQtyInput.replace(',', '.'));
    if (isNaN(partialQty) || partialQty <= 0) {
      Toast.show({ type: 'error', text1: 'Cantidad inválida', text2: 'Ingresá un número mayor a 0.' });
      return;
    }
    const orderData = selectedOrder.data;
    const totalQty = orderData.quantity || 0;
    const alreadyConfirmedQty = orderData.confirmedQty || 0;
    const maxPartial = totalQty - alreadyConfirmedQty;
    if (partialQty > maxPartial) {
      Toast.show({ type: 'error', text1: 'Excede la cantidad pendiente', text2: `Máximo a confirmar: ${maxPartial} unidades.` });
      return;
    }
    try {
      setProcessingOrder(true);
      const currentUser = auth.currentUser?.email || 'Sistema';
      const totalLts = orderData.litersConsumed || 0;
      const alreadyConfirmedLts = orderData.confirmedLts || 0;
      // Proporción de litros que corresponde a esta confirmación parcial
      const partialLts = totalQty > 0 ? Number(((partialQty / totalQty) * totalLts).toFixed(2)) : 0;

      // 1. Inyectar Producto Terminado parcial
      await registerMovement(currentUser, 'INGRESO_OE_PARCIAL', orderData.company, {
          itemName: orderData.itemName,
          quantity: partialQty,
          stockType: 'FINAL',
          batchInternal: orderData.batchInternal,
          unit: orderData.unit,
          status: 'APTO',
          batchProvider: orderData.batchProvider,
          expiryDate: orderData.expiryDate
      });

      // 2. Actualizar la orden con el acumulado confirmado
      const { updateDoc, doc: firestoreDoc, increment } = await import('firebase/firestore');
      await updateDoc(firestoreDoc(db, 'Orders', selectedOrder.id), {
        'data.confirmedQty': (alreadyConfirmedQty + partialQty),
        'data.confirmedLts': (alreadyConfirmedLts + partialLts),
        lastUpdated: serverTimestamp()
      });

      setPartialModalVisible(false);
      setPartialQtyInput('');
      Toast.show({ type: 'success', text1: `+${partialQty} unidades confirmadas`, text2: `Quedan ${maxPartial - partialQty} unidades pendientes.` });
    } catch (error) {
      console.error(error);
      Toast.show({ type: 'error', text1: 'Error', text2: 'No se pudo registrar la confirmación parcial.' });
    } finally {
      setProcessingOrder(false);
    }
  };

  const returnInsumoStock = async (company, fuzzyKeywords, quantityToReturn, fallbackName, userEmail, batchId, insumoType) => {
    try {
      const inventoryRef = collection(db, "Inventory");
      const q = query(
        inventoryRef,
        where("company", "==", company),
        where("stockType", "==", "INSUMOS")
      );
      const snap = await getDocs(q);

      let matchedDoc = null;
      for (const d of snap.docs) {
        const data = d.data();
        if (matchesFuzzyItem(data.itemName, fuzzyKeywords)) {
          matchedDoc = { id: d.id, ...data };
          break;
        }
      }

      if (matchedDoc) {
        const docRef = doc(db, "Inventory", matchedDoc.id);
        await updateDoc(docRef, {
          quantity: increment(quantityToReturn),
          lastUpdated: serverTimestamp()
        });
      } else {
        await addDoc(inventoryRef, {
          itemName: fallbackName,
          company: company,
          stockType: 'INSUMOS',
          quantity: quantityToReturn,
          unit: 'Uds',
          status: 'APTO',
          batchInternal: 'S/D',
          createdAt: serverTimestamp(),
          lastUpdated: serverTimestamp()
        });
      }

      await addDoc(collection(db, "AuditLog"), {
        user: userEmail,
        action: 'DEVOLUCION_RECHAZO_OE',
        company: company,
        itemName: matchedDoc ? matchedDoc.itemName : fallbackName,
        quantity: quantityToReturn,
        unit: 'Uds',
        stockType: 'INSUMOS',
        batchInternal: batchId,
        details: `OE ${batchId} Rechazada - Devolución de ${insumoType} (${quantityToReturn} Uds)`,
        timestamp: serverTimestamp()
      });
    } catch (err) {
      console.error(`Error devolviendo ${insumoType}:`, err);
    }
  };

  const handleRejectOrder = async () => {
    if (!selectedOrder) return;

    const executeRejection = async () => {
      try {
        setProcessingOrder(true);
        const currentUser = auth.currentUser?.email || 'Sistema';
        const orderData = selectedOrder.data || {};
        const batchId = orderData.batchInternal;

        const totalLts = Number(orderData.litersConsumed) || 0;
        const confirmedLts = Number(orderData.confirmedLts) || 0;
        const ltsToReturn = parseFloat((totalLts - confirmedLts).toFixed(2));

        const totalQty = Number(orderData.quantity) || 0;
        const confirmedQty = Number(orderData.confirmedQty) || 0;
        const unitsToReturn = Math.max(0, totalQty - confirmedQty);

        const presentation = Number(orderData.presentation) || 20;
        const isContainer = presentation === 1000 || orderData.brandBidon === 'CONTENEDOR';

        // 1. DETERMINAR Y DEVOLVER EL GRANEL RESERVADO
        if (ltsToReturn > 0) {
          let granelName = orderData.granelItemName;

          if (!granelName && batchId) {
            try {
              const qAudit = query(
                collection(db, "AuditLog"),
                where("action", "==", "CONSUMO_ENVASADO"),
                where("batchInternal", "==", batchId)
              );
              const auditSnap = await getDocs(qAudit);
              if (!auditSnap.empty) {
                granelName = auditSnap.docs[0].data().itemName;
              }
            } catch (err) {
              console.warn("No se pudo obtener granel desde AuditLog:", err);
            }
          }

          if (!granelName) {
            const rawCommName = (orderData.itemName || '').split(' - ')[0].trim().toUpperCase();
            granelName = EQUIVALENCIES_MAP[rawCommName] || `GRANEL ${rawCommName}`;
          }

          await registerMovement(currentUser, 'DEVOLUCION_RECHAZO_OE', orderData.company || companyName, {
            itemName: granelName,
            quantity: ltsToReturn,
            stockType: 'GRANEL',
            batchInternal: batchId,
            batchProvider: orderData.batchProvider || 'S/D',
            expiryDate: orderData.expiryDate || 'S/V',
            unit: 'Lts',
            status: 'APTO',
            details: `OE ${batchId} Rechazada - Devolución de Granel (${ltsToReturn} Lts)`
          });
        }

        // 2. DEVOLVER INSUMOS (BIDONES, CAJAS, ETIQUETAS) SI NO ES CONTENEDOR
        if (!isContainer && unitsToReturn > 0) {
          const rawCommName = (orderData.itemName || '').split(' - ')[0].trim().toUpperCase();

          // A) DEVOLVER BIDONES
          const capacityKeywords = getCapacityKeywords(presentation);
          const brandForReturn = orderData.brandBidon || 'H2O';
          const bidonBrandKeywords = brandForReturn === 'WATERDAY' ? ['WATERDAY', 'WATER DAY'] : brandForReturn;
          const fuzzyBidon = ['BIDON', capacityKeywords, bidonBrandKeywords];
          const fallbackBidonName = `BIDON ${presentation}L ${brandForReturn}`;

          await returnInsumoStock('STOCK_CENTRAL_INSUMOS', fuzzyBidon, unitsToReturn, fallbackBidonName, currentUser, batchId, 'Bidones');

          // B) DEVOLVER CAJAS (si correspondían)
          const appliesBox = (presentation === 5 || presentation === 1) && orderData.brandCaja && orderData.brandCaja !== 'SIN CAJAS';
          if (appliesBox) {
            const totalBoxes = Number(orderData.requiredBoxes) || 0;
            const boxesToReturn = totalQty > 0 ? Math.ceil((unitsToReturn / totalQty) * totalBoxes) : 0;
            if (boxesToReturn > 0) {
              const boxFormat = presentation === 5 ? 'x5' : 'x1';
              const boxKeywords = presentation === 5
                ? ['x5', 'X5', 'X 5', 'x4', 'X4', 'X 4', '5L', '5 L']
                : ['x1', 'X1', 'X 1', 'x12', 'X12', 'X 12', '1L', '1 L'];
              const fuzzyCaja = ['CAJA', boxKeywords, orderData.brandCaja];
              const fallbackCajaName = `CAJA ${boxFormat} ${orderData.brandCaja}`;

              await returnInsumoStock('STOCK_CENTRAL_INSUMOS', fuzzyCaja, boxesToReturn, fallbackCajaName, currentUser, batchId, 'Cajas');
            }
          }

          // C) DEVOLVER ETIQUETAS
          const labelKeywords = getLabelKeywords(rawCommName);
          const fuzzyEtiqueta = ['ETIQUETA', capacityKeywords, labelKeywords];
          const fallbackEtiquetaName = `ETIQUETA ${presentation}L ${rawCommName}`;

          await returnInsumoStock('STOCK_CENTRAL_INSUMOS', fuzzyEtiqueta, unitsToReturn, fallbackEtiquetaName, currentUser, batchId, 'Etiquetas');
        }

        // 3. ACTUALIZAR ESTADO DE LA ORDEN
        await updateOrderStatus(selectedOrder.id, 'RECHAZADO', currentUser);

        Toast.show({
          type: 'info',
          text1: 'OE Rechazada',
          text2: 'El granel y los insumos han sido devueltos al stock.'
        });

        setOrderModalVisible(false);
      } catch (error) {
        console.error("Error al rechazar OE:", error);
        Alert.alert("Error", "No se pudo rechazar la orden.");
      } finally {
        setProcessingOrder(false);
      }
    };

    if (Platform.OS === 'web') {
      if (window.confirm("¿Estás seguro que deseas rechazar esta Orden de Envasado? Los litros de granel y los insumos reservados volverán al stock.")) {
        executeRejection();
      }
    } else {
      Alert.alert(
        "Rechazar Orden de Envasado",
        "¿Estás seguro que deseas rechazar esta orden? Los litros de granel y los insumos reservados volverán al stock.",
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
      case 'RECHAZADO': return '#ef4444';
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
        <View style={{alignItems: 'center'}}>
          <Text style={styles.headerTitle}>Órdenes de Envasado</Text>
          <Text style={styles.headerSub}>{companyName}</Text>
        </View>
        <View style={{ width: 28 }} />
      </View>

      {viewMode === 'LIST' ? (
        <View style={[styles.container, { flex: 1 }]}>
          {canCreateOrders(auth.currentUser?.email) && (
            <TouchableOpacity style={styles.newOrderBtn} onPress={() => setViewMode('CREATE')}>
              <Plus color="#fff" size={20} />
              <Text style={styles.newOrderBtnText}>NUEVA OE</Text>
            </TouchableOpacity>
          )}
          
          <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', borderRadius: 12, borderWidth: 1, borderColor: '#e2e8f0', paddingHorizontal: 12, marginBottom: 14 }}>
            <Search color="#94a3b8" size={18} />
            <TextInput
              style={{ flex: 1, paddingVertical: 10, paddingHorizontal: 8, fontSize: 14, color: '#0f172a', fontWeight: '600' }}
              placeholder="Buscar OE por producto, lote, cliente o estado..."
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
                const hay = `${d.itemName || ''} ${d.commercialName || ''} ${d.granelItemName || ''} ${d.batchInternal || ''} ${d.clientName || ''} ${d.clientLot || ''} ${item.status || ''}`
                  .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
                return hay.includes(q);
              })}
              searchQuery={orderSearchQuery}
              emptyText="No hay órdenes de envasado registradas."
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
                  <Text style={styles.orderCardSub}>Lote: {item.data.batchInternal}</Text>
                  <Text style={styles.orderCardSub}>Cantidad: <Text style={{fontWeight: '700', color: '#0f172a'}}>{item.data.quantity} {item.data.unit === 'Lts' ? 'Lts' : 'Uds'}</Text></Text>
                  {/* BARRA DE PROGRESO PARCIAL */}
                  {item.data.confirmedQty > 0 && item.status !== 'FINALIZADO' && (() => {
                    const pct = Math.min(100, Math.round((item.data.confirmedQty / item.data.quantity) * 100));
                    return (
                      <View style={{ marginTop: 8 }}>
                        <Text style={{ fontSize: 11, color: '#f59e0b', fontWeight: '800', marginBottom: 4 }}>
                          ⚡ Parcial: {item.data.confirmedQty}/{item.data.quantity} Uds ({pct}%)
                        </Text>
                        <View style={styles.progressTrack}>
                          <View style={[styles.progressFill, { width: `${pct}%` }]} />
                        </View>
                      </View>
                    );
                  })()}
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

          {/* 1. SELECCIÓN DE PRODUCTO TERMINADO */}
          <Text style={styles.sectionTitle}>1. Producto a Envasar (PT)</Text>
          <View style={[styles.card, { zIndex: 9999, elevation: 9999 }]}>
            <Text style={styles.label}>Nombre Comercial del Producto Final</Text>
            <AutocompleteInput 
              data={PRODUCTS_FINAL_LIST}
              value={commercialName}
              onChangeText={setCommercialName}
              placeholder="Ej: ACTION"
              icon={<Tag color="#94a3b8" size={20} />}
              allowCustom={true}
            />
          </View>

          {/* 2. SELECCIÓN DE LOTE GRANEL */}
          {commercialName ? (
            <>
              <Text style={styles.sectionTitle}>2. Lote de Granel Aprobado</Text>
              <View style={styles.card}>
                {loading ? (
                  <ActivityIndicator color="#3b82f6" size="large" style={{ marginVertical: 20 }} />
                ) : filteredApprovedLots.length === 0 ? (
                  <View style={styles.emptyBox}>
                    <AlertCircle color="#94a3b8" size={32} style={{marginBottom: 10}}/>
                    <Text style={styles.emptyText}>No hay lotes de GRANEL aprobados disponibles para este producto.</Text>
                  </View>
                ) : (
                  (() => {
                    const groupedApprovedLots = filteredApprovedLots.reduce((acc, lot) => {
                      const name = lot.itemName || 'S/N';
                      if (!acc[name]) {
                        acc[name] = {
                          itemName: name,
                          totalQuantity: 0,
                          lots: []
                        };
                      }
                      acc[name].totalQuantity += lot.quantity;
                      acc[name].lots.push(lot);
                      return acc;
                    }, {});

                const sortedGroupedLots = Object.values(groupedApprovedLots).sort((a, b) => a.itemName.localeCompare(b.itemName));

                return sortedGroupedLots.map((group) => {
                  const isExpanded = expandedGroups.includes(group.itemName) || sortedGroupedLots.length === 1;
                  return (
                    <View key={group.itemName} style={styles.groupContainer}>
                      <TouchableOpacity 
                        style={styles.groupHeader}
                        onPress={() => toggleGroup(group.itemName)}
                      >
                        <View style={{ flex: 1 }}>
                          <Text style={styles.groupTitle}>{formatDisplayName(group.itemName)}</Text>
                          <Text style={styles.groupSub}>Disponible: {group.totalQuantity.toFixed(2)} Lts ({group.lots.length} Lote/s)</Text>
                        </View>
                        {isExpanded ? <ChevronUp color="#64748b" size={20} /> : <ChevronDown color="#64748b" size={20} />}
                      </TouchableOpacity>
                      
                      {isExpanded && (
                        <View style={styles.groupContent}>
                          {group.lots.map((lot) => (
                            <TouchableOpacity
                              key={lot.id}
                              style={[styles.lotCard, selectedLot?.id === lot.id && styles.lotCardSelected]}
                              onPress={() => setSelectedLot(lot)}
                            >
                              <View style={styles.lotHeader}>
                                <Text style={[styles.lotName, selectedLot?.id === lot.id && styles.lotNameSelected]}>
                                  {formatDisplayName(lot.itemName)}
                                </Text>
                                {selectedLot?.id === lot.id && <CheckCircle2 color="#3b82f6" size={20} />}
                              </View>
                              <Text style={styles.lotText}>Lote Interno: {lot.batchInternal}</Text>
                              <Text style={styles.lotText}>Disponible: {lot.quantity.toFixed(2)} Lts</Text>
                            </TouchableOpacity>
                          ))}
                        </View>
                      )}
                    </View>
                  );
                });
              })()
            )}
          </View>
            </>
          ) : null}

          {/* 3. PARÁMETROS DE ENVASADO E INSUMOS */}
          {selectedLot && (
            <>
              <Text style={styles.sectionTitle}>3. Parámetros de Envasado e Insumos</Text>
              <View style={styles.card}>

                <Text style={styles.label}>Capacidad / Tipo de Envase</Text>
                <View style={styles.chipRow}>
                  {BIDON_CAPACITIES.map(cap => (
                    <TouchableOpacity 
                      key={cap} 
                      style={[styles.chip, formData.presentation === cap && styles.chipActive, cap === 1000 && styles.chipContainer]}
                      onPress={() => setFormData({...formData, presentation: cap})}
                    >
                      <Droplet color={formData.presentation === cap ? '#fff' : (cap === 1000 ? '#7c3aed' : '#64748b')} size={14} style={{marginRight: 4}}/>
                      <Text style={[styles.chipText, formData.presentation === cap && styles.chipTextActive]}>{BIDON_LABELS[cap] || `${cap}L`}</Text>
                    </TouchableOpacity>
                  ))}
                </View>

                {!isContainer && (
                  <>
                    <Text style={styles.label}>Marca del Bidón</Text>
                    <View style={styles.chipRow}>
                      {BIDON_BRANDS.map(brand => (
                        <TouchableOpacity 
                          key={brand} 
                          style={[styles.chip, formData.brandBidon === brand && styles.chipActive]}
                          onPress={() => setFormData({...formData, brandBidon: brand})}
                        >
                          <Building2 color={formData.brandBidon === brand ? '#fff' : '#64748b'} size={14} style={{marginRight: 4}}/>
                          <Text style={[styles.chipText, formData.brandBidon === brand && styles.chipTextActive]}>{brand}</Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  </>
                )}

                <View style={styles.inputGroup}>
                  <Text style={styles.label}>{isContainer ? 'Litros a Envasar (Contenedor)' : 'Unidades (Bidones) a Envasar'}</Text>
                  <View style={styles.inputWrapper}>
                    <Container color="#94a3b8" size={20} style={styles.inputIcon} />
                    <TextInput 
                      style={styles.input} 
                      placeholder="Ej: 160" 
                      keyboardType="numeric"
                      value={formData.unitsProduced}
                      onChangeText={(txt) => setFormData({...formData, unitsProduced: txt})}
                    />
                  </View>
                </View>
                
                <View style={styles.inputGroup}>
                  <Text style={styles.label}>Nombre Cliente (Opcional - Para etiqueta personalizada)</Text>
                  <View style={styles.inputWrapper}>
                    <Building2 color="#94a3b8" size={20} style={styles.inputIcon} />
                    <TextInput 
                      style={styles.input} 
                      placeholder="Ej: Agropecuaria Don Juan" 
                      value={formData.clientName}
                      onChangeText={(txt) => setFormData({...formData, clientName: txt})}
                    />
                  </View>
                </View>

                <View style={styles.inputGroup}>
                  <Text style={styles.label}>Lote Cliente (Opcional - Para etiqueta personalizada)</Text>
                  <View style={styles.inputWrapper}>
                    <Tag color="#94a3b8" size={20} style={styles.inputIcon} />
                    <TextInput 
                      style={styles.input} 
                      placeholder="Ej: LOTE-EXT-2026" 
                      value={formData.clientLot}
                      onChangeText={(txt) => setFormData({...formData, clientLot: txt})}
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
                          onPress={() => setFormData({...formData, brandCaja: brand})}
                        >
                          <Box color={formData.brandCaja === brand ? '#fff' : '#64748b'} size={14} style={{marginRight: 4}}/>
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
                  <Text style={styles.impactLabel}>Granel a Consumir:</Text>
                  <Text style={[styles.impactValue, isOverdraft && {color: '#ef4444'}]}>
                    -{litersToConsume} Lts
                  </Text>
                </View>
                <View style={styles.impactRow}>
                  <Text style={styles.impactLabel}>Saldo Final en Lote:</Text>
                  <Text style={[styles.impactValue, isOverdraft && {color: '#ef4444'}]}>
                    {remainingLiters.toFixed(2)} Lts
                  </Text>
                </View>
                
                <View style={[styles.divider, { backgroundColor: '#e2e8f0' }]} />
                
                <View style={styles.impactRow}>
                  <Text style={styles.impactLabel}>Prod. Terminado a Generar:</Text>
                  <Text style={[styles.impactValue, {color: '#10b981'}]}>
                    +{units} Bidones de {commercialName.toUpperCase() || '...'} {presentation}L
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
                    <Text style={styles.submitText}>CONFIRMAR Y EMITIR OE</Text>
                  </>
                )}
              </TouchableOpacity>
            </>
          )}
          <View style={{height: 50}} />
        </ScrollView>
      )}

      {/* MODAL DETALLES DE ORDEN */}
      <Modal visible={orderModalVisible} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setOrderModalVisible(false)}>
        <SafeAreaView style={{flex: 1, backgroundColor: '#f8fafc'}}>
          <View style={styles.header}>
            <TouchableOpacity onPress={() => setOrderModalVisible(false)} style={styles.backBtn}>
              <ChevronLeft color="#0f172a" size={28} />
            </TouchableOpacity>
            <View style={{alignItems: 'center'}}>
              <Text style={styles.headerTitle}>Detalle de OE</Text>
              <Text style={styles.headerSub}>{selectedOrder?.data?.batchInternal}</Text>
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
          <ScrollView maximumZoomScale={1} style={{flex: 1, padding: 20}}>
            <View style={styles.card}>
              <Text style={{fontSize: 20, fontWeight: '900', color: '#0f172a', marginBottom: 5}}>{selectedOrder?.data?.itemName}</Text>
              <View style={[styles.statusBadge, { alignSelf: 'flex-start', backgroundColor: getStatusColor(selectedOrder?.status), marginBottom: 15 }]}>
                 <Text style={styles.statusText}>{selectedOrder?.status}</Text>
              </View>
              <Text style={{fontSize: 14, color: '#475569', marginBottom: 5}}>Cantidad: <Text style={{fontWeight: '800', color: '#0f172a'}}>{selectedOrder?.data?.quantity} Bidones ({selectedOrder?.data?.presentation}L)</Text></Text>
              <Text style={{fontSize: 14, color: '#475569', marginBottom: 5}}>Granel Consumido: <Text style={{fontWeight: '800', color: '#0f172a'}}>{selectedOrder?.data?.litersConsumed} Lts</Text></Text>
              <Text style={{fontSize: 14, color: '#475569', marginBottom: selectedOrder?.data?.clientName ? 5 : 15}}>Lote de Origen: <Text style={{fontWeight: '800', color: '#0f172a'}}>{selectedOrder?.data?.batchInternal}</Text></Text>
              {selectedOrder?.data?.clientName ? <Text style={{fontSize: 14, color: '#475569', marginBottom: 5}}>Cliente: <Text style={{fontWeight: '800', color: '#0f766e'}}>{selectedOrder.data.clientName}</Text></Text> : null}
              {selectedOrder?.data?.clientLot ? <Text style={{fontSize: 14, color: '#475569', marginBottom: 15}}>Lote Cliente: <Text style={{fontWeight: '800', color: '#0f766e'}}>{selectedOrder.data.clientLot}</Text></Text> : null}
              
              <Text style={{fontSize: 14, fontWeight: '800', color: '#334155', marginBottom: 10, textTransform: 'uppercase'}}>Insumos Reservados</Text>
              <View style={{backgroundColor: '#f1f5f9', padding: 10, borderRadius: 8, marginBottom: 8}}>
                <Text style={{fontSize: 13, fontWeight: '800', color: '#1e293b'}}>BIDON {selectedOrder?.data?.presentation}L {selectedOrder?.data?.brandBidon}</Text>
                <Text style={{fontSize: 12, color: '#64748b'}}>Consumo: {selectedOrder?.data?.quantity} Uds</Text>
              </View>
              {selectedOrder?.data?.requiredBoxes > 0 && (
                <View style={{backgroundColor: '#f1f5f9', padding: 10, borderRadius: 8, marginBottom: 8}}>
                  <Text style={{fontSize: 13, fontWeight: '800', color: '#1e293b'}}>CAJA {selectedOrder?.data?.brandCaja}</Text>
                  <Text style={{fontSize: 12, color: '#64748b'}}>Consumo: {selectedOrder?.data?.requiredBoxes} Uds</Text>
                </View>
              )}
              
              {(() => {
                const productName = selectedOrder?.data?.productName || selectedOrder?.data?.formulaName || '';
                const eigDoc = eigDocs.find(e => e.linkedName?.toUpperCase() === productName.toUpperCase());
                if (!eigDoc) return null;
                return (
                  <TouchableOpacity
                    onPress={() => setEigModalDoc(eigDoc)}
                    style={[styles.mainButton, { backgroundColor: '#0f766e', marginTop: 15 }]}
                  >
                    <ShieldAlert color="#fff" size={20} />
                    <Text style={[styles.submitText, { color: '#fff' }]}>⚠️ Info EIG — {eigDoc.title}</Text>
                  </TouchableOpacity>
                );
              })()}
            </View>

            {selectedOrder?.status === 'ENVIADO' && (
              <View>
                <TouchableOpacity style={[styles.mainButton, {backgroundColor: '#f59e0b'}]} onPress={handleAcceptOrder} disabled={processingOrder}>
                  {processingOrder ? <ActivityIndicator color="#fff" /> : (
                    <>
                      <CheckSquare color="#fff" size={20} />
                      <Text style={styles.submitText}>Aceptar Orden (Iniciar)</Text>
                    </>
                  )}
                </TouchableOpacity>
                <TouchableOpacity style={[styles.mainButton, {backgroundColor: '#ef4444', marginTop: 10}]} onPress={handleRejectOrder} disabled={processingOrder}>
                  {processingOrder ? <ActivityIndicator color="#fff" /> : (
                    <>
                      <XCircle color="#fff" size={20} />
                      <Text style={styles.submitText}>Rechazar OE</Text>
                    </>
                  )}
                </TouchableOpacity>
              </View>
            )}

            {selectedOrder?.status === 'EN_PROCESO' && (() => {
              const total = selectedOrder.data.quantity || 0;
              const confirmed = selectedOrder.data.confirmedQty || 0;
              const pct = total > 0 ? Math.min(100, Math.round((confirmed / total) * 100)) : 0;
              return (
                <View style={{ marginTop: 20 }}>
                  {confirmed > 0 && (
                    <View style={{ marginBottom: 16, backgroundColor: '#fffbeb', borderRadius: 14, padding: 14, borderWidth: 1, borderColor: '#fde68a' }}>
                      <Text style={{ fontSize: 13, fontWeight: '800', color: '#92400e', marginBottom: 8 }}>⚡ Progreso de Envasado</Text>
                      <View style={styles.progressTrack}>
                        <View style={[styles.progressFill, { width: `${pct}%` }]} />
                      </View>
                      <Text style={{ fontSize: 12, color: '#78350f', marginTop: 6, fontWeight: '700' }}>
                        {confirmed} / {total} Uds confirmadas ({pct}%) — Quedan {total - confirmed} Uds
                      </Text>
                    </View>
                  )}
                  <TouchableOpacity
                    style={[styles.mainButton, { backgroundColor: '#f59e0b' }]}
                    onPress={() => { setPartialQtyInput(''); setPartialModalVisible(true); }}
                    disabled={processingOrder}
                  >
                    {processingOrder ? <ActivityIndicator color="#fff" /> : (
                      <>
                        <Save color="#fff" size={20} />
                        <Text style={styles.submitText}>Confirmar Parcial</Text>
                      </>
                    )}
                  </TouchableOpacity>
                  <TouchableOpacity style={[styles.mainButton, {backgroundColor: '#10b981'}]} onPress={handleFinalizeOrder} disabled={processingOrder}>
                    {processingOrder ? <ActivityIndicator color="#fff" /> : (
                      <>
                        <CheckCircle2 color="#fff" size={20} />
                        <Text style={styles.submitText}>Finalizar Orden Completa</Text>
                      </>
                    )}
                  </TouchableOpacity>
                </View>
              );
            })()}

            {(selectedOrder?.status === 'ENVIADO' || selectedOrder?.status === 'EN_PROCESO') && (
              <TouchableOpacity
                style={[styles.mainButton, { backgroundColor: '#ef4444', marginTop: 12 }]}
                onPress={handleRejectOrder}
                disabled={processingOrder}
              >
                {processingOrder ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <>
                    <XCircle color="#fff" size={20} />
                    <Text style={styles.submitText}>Rechazar y Devolver Stock</Text>
                  </>
                )}
              </TouchableOpacity>
            )}

            <View style={{height: 40}}/>
          </ScrollView>
        </SafeAreaView>
      </Modal>

      {/* MODAL CONFIRMACIÓN PARCIAL */}
      <Modal visible={partialModalVisible} transparent animationType="fade" onRequestClose={() => setPartialModalVisible(false)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(15,23,42,0.6)', justifyContent: 'center', padding: 24 }}>
          <View style={{ backgroundColor: '#fff', borderRadius: 20, padding: 22, elevation: 20 }}>
            <Text style={{ fontSize: 17, fontWeight: '900', color: '#0f172a', marginBottom: 4 }}>Confirmar Envasado Parcial</Text>
            <Text style={{ fontSize: 13, color: '#64748b', marginBottom: 6 }}>
              {selectedOrder?.data?.itemName}
            </Text>
            {(() => {
              const total = selectedOrder?.data?.quantity || 0;
              const confirmed = selectedOrder?.data?.confirmedQty || 0;
              const pending = total - confirmed;
              return (
                <Text style={{ fontSize: 13, color: '#f59e0b', fontWeight: '800', marginBottom: 16 }}>
                  Pendiente: {pending} Uds de {total}
                </Text>
              );
            })()}
            <Text style={{ fontSize: 11, fontWeight: '800', color: '#64748b', marginBottom: 6, textTransform: 'uppercase' }}>Unidades Envasadas Ahora</Text>
            <TextInput
              style={{ backgroundColor: '#f8fafc', borderRadius: 12, borderWidth: 1, borderColor: '#e2e8f0', padding: 14, fontSize: 18, fontWeight: '800', color: '#0f172a', marginBottom: 20 }}
              keyboardType="numeric"
              placeholder={`Máx: ${(selectedOrder?.data?.quantity || 0) - (selectedOrder?.data?.confirmedQty || 0)}`}
              placeholderTextColor="#94a3b8"
              value={partialQtyInput}
              onChangeText={setPartialQtyInput}
              autoFocus
            />
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <TouchableOpacity
                style={{ flex: 1, backgroundColor: '#f1f5f9', borderRadius: 12, padding: 14, alignItems: 'center' }}
                onPress={() => setPartialModalVisible(false)}
              >
                <Text style={{ fontWeight: '800', color: '#64748b' }}>Cancelar</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={{ flex: 1, backgroundColor: '#f59e0b', borderRadius: 12, padding: 14, alignItems: 'center' }}
                onPress={handlePartialConfirm}
                disabled={processingOrder}
              >
                {processingOrder ? <ActivityIndicator color="#fff" size="small" /> : <Text style={{ fontWeight: '900', color: '#fff' }}>CONFIRMAR</Text>}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* MODAL EIG INFO */}
      <Modal visible={!!eigModalDoc} transparent animationType="fade" onRequestClose={() => setEigModalDoc(null)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(15,23,42,0.6)', justifyContent: 'center', padding: 24 }}>
          <View style={{ backgroundColor: '#fff', borderRadius: 20, padding: 22, elevation: 20 }}>
            <View style={{ flexDirection: 'row', alignItems: 'flex-start', marginBottom: 16, gap: 10 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                <ShieldAlert size={22} color="#0f766e" />
                <View>
                  <Text style={{ fontSize: 16, fontWeight: '900', color: '#0f172a' }}>{eigModalDoc?.title}</Text>
                  <Text style={{ fontSize: 11, color: '#64748b', fontWeight: '700', marginTop: 2 }}>{eigModalDoc?.linkedName}</Text>
                </View>
              </View>
              <TouchableOpacity onPress={() => setEigModalDoc(null)}>
                <X size={24} color="#64748b" />
              </TouchableOpacity>
            </View>
            {eigModalDoc?.notes ? (
              <View style={{ backgroundColor: '#f0fdfa', borderRadius: 12, padding: 14, marginBottom: 14 }}>
                <Text style={{ fontSize: 10, fontWeight: '900', color: '#0f766e', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 8 }}>Observaciones de Seguridad</Text>
                <Text style={{ fontSize: 14, color: '#134e4a', lineHeight: 22 }}>{eigModalDoc.notes}</Text>
              </View>
            ) : null}
            {eigModalDoc?.pdfUrl && (
              <TouchableOpacity
                style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: '#0369a1', padding: 14, borderRadius: 12, marginBottom: 10 }}
                onPress={() => Linking.openURL(eigModalDoc.pdfUrl).catch(() => Alert.alert('Error', 'No se pudo abrir el PDF.'))}
              >
                <FileText size={16} color="#fff" />
                <Text style={{ color: '#fff', fontWeight: '800', fontSize: 14 }}>Abrir Hoja Técnica (PDF)</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity onPress={() => setEigModalDoc(null)} style={{ alignItems: 'center', padding: 12 }}>
              <Text style={{ color: '#94a3b8', fontWeight: '800', fontSize: 14 }}>Cerrar</Text>
            </TouchableOpacity>
          </View>
        </View>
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
  chipContainer: { borderColor: '#7c3aed', borderWidth: 1.5 },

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
  progressTrack: { height: 8, backgroundColor: '#e2e8f0', borderRadius: 10, overflow: 'hidden' },
  progressFill: { height: 8, backgroundColor: '#f59e0b', borderRadius: 10 },
});