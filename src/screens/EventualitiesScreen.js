import React, { useState, useEffect } from 'react';
import { 
  View, Text, StyleSheet, FlatList, TextInput, TouchableOpacity, Alert, 
  ActivityIndicator, SafeAreaView, KeyboardAvoidingView, Platform, ScrollView, Modal
} from 'react-native';
import { auth, db } from '../config/firebase';
import { collection, query, orderBy, onSnapshot, addDoc, updateDoc, serverTimestamp, deleteDoc, doc } from 'firebase/firestore';
import { 
  ChevronLeft, Search, Plus, Calendar, Clock, Trash2, Container, 
  Edit2, ArrowDownCircle, ArrowUpCircle, RefreshCw, CheckCircle2, X, ChevronDown, ChevronUp, FileText
} from 'lucide-react-native';
import Toast from 'react-native-toast-message';
import { isAdmin } from '../config/permissions';

const QUICK_BIDON_PRESETS = ['BIDON 20L', 'BIDON 10L', 'BIDON 5L', 'BIDON 1L'];

export default function EventualitiesScreen({ navigation }) {
  const [activeTab, setActiveTab] = useState('NOTES'); // 'NOTES' | 'AGROCUBE'

  // --- ESTADOS DE NOTAS / EVENTUALIDADES ---
  const [eventualities, setEventualities] = useState([]);
  const [filteredEventualities, setFilteredEventualities] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [newNote, setNewNote] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [loading, setLoading] = useState(true);

  // --- ESTADOS DE DEUDA AGROCUBE ---
  const [agrocubeItems, setAgrocubeItems] = useState([]);
  const [agrocubeMovements, setAgrocubeMovements] = useState([]);
  const [showMovements, setShowMovements] = useState(false);

  // Modal agregar nuevo tipo de bidón Agrocube
  const [addItemModalVisible, setAddItemModalVisible] = useState(false);
  const [newItemName, setNewItemName] = useState('BIDON 20L');
  const [newItemStock, setNewItemStock] = useState('');
  const [newItemDebt, setNewItemDebt] = useState('0');
  const [savingAgrocube, setSavingAgrocube] = useState(false);

  // Modal movimiento rápido (INGRESO | PRESTAMO | USADO_ELLOS | DEVOLUCION)
  const [actionModal, setActionModal] = useState(null); // { item, mode }
  const [actionQty, setActionQty] = useState('');
  const [actionNote, setActionNote] = useState('');

  // Modal edición directa (stock + deuda)
  const [editModalItem, setEditModalItem] = useState(null);
  const [editStockVal, setEditStockVal] = useState('');
  const [editDebtVal, setEditDebtVal] = useState('');
  const [editReason, setEditReason] = useState('');

  const isUserAdmin = isAdmin(auth.currentUser?.email);

  useEffect(() => {
    const q = query(collection(db, 'Eventualities'), orderBy('createdAt', 'desc'));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const notes = [];
      const agroStock = [];
      const agroMoves = [];

      snapshot.docs.forEach(d => {
        const item = { id: d.id, ...d.data() };
        if (item.docType === 'AGROCUBE_STOCK') {
          agroStock.push(item);
        } else if (item.docType === 'AGROCUBE_MOVEMENT') {
          agroMoves.push(item);
        } else {
          notes.push(item);
        }
      });

      agroStock.sort((a, b) => (a.name || '').localeCompare(b.name || ''));

      setEventualities(notes);
      setFilteredEventualities(notes);
      setAgrocubeItems(agroStock);
      setAgrocubeMovements(agroMoves);
      setLoading(false);
    }, (error) => {
      console.error(error);
      setLoading(false);
      Toast.show({ type: 'error', text1: 'Error', text2: 'No se pudieron cargar las eventualidades.' });
    });

    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (!searchQuery.trim()) {
      setFilteredEventualities(eventualities);
      return;
    }
    const lowerQuery = searchQuery.toLowerCase();
    const filtered = eventualities.filter(item => 
      (item.text && item.text.toLowerCase().includes(lowerQuery)) ||
      (item.user && item.user.toLowerCase().includes(lowerQuery))
    );
    setFilteredEventualities(filtered);
  }, [searchQuery, eventualities]);

  // ======================================================================
  // FUNCIONES DE NOTAS
  // ======================================================================
  const handleSaveNote = async () => {
    if (!newNote.trim()) return;

    try {
      setIsSaving(true);
      await addDoc(collection(db, 'Eventualities'), {
        text: newNote.trim(),
        user: auth.currentUser?.email || 'Sistema',
        createdAt: serverTimestamp()
      });
      setNewNote('');
      Toast.show({ type: 'success', text1: 'Nota guardada', text2: 'El registro se guardó correctamente.' });
    } catch (error) {
      console.error(error);
      Toast.show({ type: 'error', text1: 'Error', text2: 'No se pudo guardar la nota.' });
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = (id, label = 'esta eventualidad') => {
    const performDelete = async () => {
      try {
        await deleteDoc(doc(db, 'Eventualities', id));
        Toast.show({ type: 'success', text1: 'Registro eliminado' });
      } catch (error) {
        Toast.show({ type: 'error', text1: 'Error', text2: 'No se pudo eliminar el registro.' });
      }
    };

    if (Platform.OS === 'web') {
      if (window.confirm(`¿Seguro que deseas eliminar ${label}?`)) {
        performDelete();
      }
    } else {
      Alert.alert("Eliminar Registro", `¿Seguro que deseas eliminar ${label}?`, [
        { text: "Cancelar", style: "cancel" },
        { text: "Eliminar", style: "destructive", onPress: performDelete }
      ]);
    }
  };

  // ======================================================================
  // FUNCIONES DE DEUDA AGROCUBE
  // ======================================================================
  const handleAddAgrocubeItem = async () => {
    const cleanName = newItemName.trim().toUpperCase();
    const initStock = Number(String(newItemStock).replace(',', '.')) || 0;
    const initDebt = Number(String(newItemDebt).replace(',', '.')) || 0;

    if (!cleanName) {
      Toast.show({ type: 'error', text1: 'Falta nombre', text2: 'Ingresá el tipo de bidón (ej. BIDON 20L).' });
      return;
    }

    const exists = agrocubeItems.find(i => (i.name || '').toUpperCase() === cleanName);
    if (exists) {
      Toast.show({ type: 'error', text1: 'Ya existe', text2: `${cleanName} ya está cargado. Podés editarlo desde su tarjeta.` });
      return;
    }

    try {
      setSavingAgrocube(true);
      const user = auth.currentUser?.email || 'Sistema';

      await addDoc(collection(db, 'Eventualities'), {
        docType: 'AGROCUBE_STOCK',
        name: cleanName,
        stockAgrocube: Math.max(0, initStock),
        deudaH2O: Math.max(0, initDebt),
        updatedBy: user,
        createdAt: serverTimestamp(),
        lastUpdated: serverTimestamp(),
      });

      await addDoc(collection(db, 'Eventualities'), {
        docType: 'AGROCUBE_MOVEMENT',
        itemName: cleanName,
        moveType: 'ALTA_INICIAL',
        quantity: initStock,
        debtDelta: initDebt,
        resultingStock: Math.max(0, initStock),
        resultingDebt: Math.max(0, initDebt),
        note: `Carga inicial (Stock: ${initStock}, Deuda: ${initDebt})`,
        user,
        createdAt: serverTimestamp(),
      });

      setAddItemModalVisible(false);
      setNewItemName('BIDON 20L');
      setNewItemStock('');
      setNewItemDebt('0');
      Toast.show({ type: 'success', text1: 'Bidón Agrocube creado', text2: `${cleanName}: ${initStock} uds.` });
    } catch (error) {
      console.error(error);
      Toast.show({ type: 'error', text1: 'Error', text2: 'No se pudo crear el registro.' });
    } finally {
      setSavingAgrocube(false);
    }
  };

  const handleConfirmAction = async () => {
    if (!actionModal) return;
    const qty = Number(String(actionQty).replace(',', '.'));
    if (isNaN(qty) || qty <= 0) {
      Toast.show({ type: 'error', text1: 'Cantidad inválida', text2: 'Ingresá una cantidad mayor a 0.' });
      return;
    }

    const { item, mode } = actionModal;
    const currentStock = Number(item.stockAgrocube) || 0;
    const currentDebt = Number(item.deudaH2O) || 0;

    let nextStock = currentStock;
    let nextDebt = currentDebt;
    let toastTitle = '';

    if (mode === 'INGRESO') {
      // Agrocube trajo/repuso bidones suyos
      nextStock = currentStock + qty;
      toastTitle = `+${qty} ingresados a stock Agrocube`;
    } else if (mode === 'PRESTAMO') {
      // H2O tomó prestados bidones de Agrocube -> baja stock de ellos y sube nuestra deuda
      nextStock = Math.max(0, currentStock - qty);
      nextDebt = currentDebt + qty;
      toastTitle = `${qty} tomados prestados (sumado a deuda)`;
    } else if (mode === 'USADO_ELLOS') {
      // Usados por Agrocube -> baja su stock, NO genera deuda para H2O
      nextStock = Math.max(0, currentStock - qty);
      toastTitle = `-${qty} descontados (usado por Agrocube)`;
    } else if (mode === 'DEVOLUCION') {
      // H2O devolvió bidones que debía -> baja deuda y vuelve al stock de ellos
      nextDebt = Math.max(0, currentDebt - qty);
      nextStock = currentStock + qty;
      toastTitle = `${qty} devueltos a Agrocube`;
    }

    try {
      setSavingAgrocube(true);
      const user = auth.currentUser?.email || 'Sistema';

      await updateDoc(doc(db, 'Eventualities', item.id), {
        stockAgrocube: nextStock,
        deudaH2O: nextDebt,
        updatedBy: user,
        lastUpdated: serverTimestamp(),
      });

      await addDoc(collection(db, 'Eventualities'), {
        docType: 'AGROCUBE_MOVEMENT',
        itemName: item.name,
        moveType: mode,
        quantity: qty,
        resultingStock: nextStock,
        resultingDebt: nextDebt,
        note: actionNote.trim(),
        user,
        createdAt: serverTimestamp(),
      });

      setActionModal(null);
      setActionQty('');
      setActionNote('');
      Toast.show({ type: 'success', text1: item.name, text2: toastTitle });
    } catch (error) {
      console.error(error);
      Toast.show({ type: 'error', text1: 'Error', text2: 'No se pudo registrar el movimiento.' });
    } finally {
      setSavingAgrocube(false);
    }
  };

  const handleSaveDirectEdit = async () => {
    if (!editModalItem) return;
    const nextStock = Number(String(editStockVal).replace(',', '.'));
    const nextDebt = Number(String(editDebtVal).replace(',', '.'));

    if (isNaN(nextStock) || nextStock < 0 || isNaN(nextDebt) || nextDebt < 0) {
      Toast.show({ type: 'error', text1: 'Valores inválidos', text2: 'Ingresá números mayores o iguales a 0.' });
      return;
    }

    try {
      setSavingAgrocube(true);
      const user = auth.currentUser?.email || 'Sistema';

      await updateDoc(doc(db, 'Eventualities', editModalItem.id), {
        stockAgrocube: nextStock,
        deudaH2O: nextDebt,
        updatedBy: user,
        lastUpdated: serverTimestamp(),
      });

      await addDoc(collection(db, 'Eventualities'), {
        docType: 'AGROCUBE_MOVEMENT',
        itemName: editModalItem.name,
        moveType: 'EDICION_MANUAL',
        quantity: nextStock,
        resultingStock: nextStock,
        resultingDebt: nextDebt,
        note: editReason.trim() || `Ajuste manual (Stock: ${editModalItem.stockAgrocube || 0} → ${nextStock} | Deuda: ${editModalItem.deudaH2O || 0} → ${nextDebt})`,
        user,
        createdAt: serverTimestamp(),
      });

      setEditModalItem(null);
      setEditReason('');
      Toast.show({ type: 'success', text1: 'Actualizado', text2: `${editModalItem.name} editado correctamente.` });
    } catch (error) {
      console.error(error);
      Toast.show({ type: 'error', text1: 'Error', text2: 'No se pudo actualizar el registro.' });
    } finally {
      setSavingAgrocube(false);
    }
  };

  const getActionMeta = (mode) => {
    switch (mode) {
      case 'INGRESO':
        return { title: 'Ingreso de Bidones Agrocube', desc: 'Suma al stock de Agrocube en planta.', color: '#10b981', btn: 'Confirmar Ingreso' };
      case 'PRESTAMO':
        return { title: 'Tomamos Prestado (Deuda)', desc: 'Descuenta del stock de Agrocube y suma a lo que debemos devolverles.', color: '#ef4444', btn: 'Registrar Préstamo' };
      case 'USADO_ELLOS':
        return { title: 'Usado por Agrocube', desc: 'Descuenta del stock de Agrocube sin sumar deuda para H2O.', color: '#2563eb', btn: 'Descontar Usado por Ellos' };
      case 'DEVOLUCION':
        return { title: 'Devolución a Agrocube', desc: 'Descuenta de nuestra deuda y suma nuevamente al stock de Agrocube.', color: '#7c3aed', btn: 'Registrar Devolución' };
      default:
        return { title: 'Movimiento', desc: '', color: '#0f172a', btn: 'Confirmar' };
    }
  };

  const getMoveBadge = (moveType) => {
    switch (moveType) {
      case 'INGRESO': return { label: '+ INGRESO AGROCUBE', color: '#059669', bg: '#ecfdf5' };
      case 'PRESTAMO': return { label: 'PRÉSTAMO (DEUDA)', color: '#dc2626', bg: '#fef2f2' };
      case 'USADO_ELLOS': return { label: 'USADO POR ELLOS', color: '#2563eb', bg: '#eff6ff' };
      case 'DEVOLUCION': return { label: 'DEVOLUCIÓN H2O', color: '#7c3aed', bg: '#f5f3ff' };
      case 'ALTA_INICIAL': return { label: 'CARGA INICIAL', color: '#0f766e', bg: '#f0fdfa' };
      default: return { label: 'EDICIÓN MANUAL', color: '#b45309', bg: '#fffbeb' };
    }
  };

  const totalAgroStock = agrocubeItems.reduce((sum, i) => sum + (Number(i.stockAgrocube) || 0), 0);
  const totalAgroDebt = agrocubeItems.reduce((sum, i) => sum + (Number(i.deudaH2O) || 0), 0);

  const renderItem = ({ item }) => {
    const date = item.createdAt ? item.createdAt.toDate() : new Date();
    const formattedDate = date.toLocaleDateString('es-AR');
    const formattedTime = date.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });

    return (
      <View style={styles.noteCard}>
        <View style={styles.noteHeader}>
          <Text style={styles.noteUser}>{item.user}</Text>
          {isUserAdmin && (
            <TouchableOpacity onPress={() => handleDelete(item.id, 'esta eventualidad')} style={{padding: 4}}>
              <Trash2 size={16} color="#ef4444" />
            </TouchableOpacity>
          )}
        </View>
        <Text style={styles.noteText}>{item.text}</Text>
        <View style={styles.noteFooter}>
          <View style={styles.footerItem}>
            <Calendar size={12} color="#94a3b8" />
            <Text style={styles.footerText}>{formattedDate}</Text>
          </View>
          <View style={styles.footerItem}>
            <Clock size={12} color="#94a3b8" />
            <Text style={styles.footerText}>{formattedTime}</Text>
          </View>
        </View>
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => (navigation.canGoBack() ? navigation.goBack() : navigation.navigate('Home'))}>
          <ChevronLeft color="#0f172a" size={28} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Eventualidades</Text>
        <View style={{ width: 30 }} />
      </View>

      {/* PESTAÑAS SUPERIORES */}
      <View style={styles.tabBar}>
        <TouchableOpacity
          style={[styles.tabBtn, activeTab === 'NOTES' && styles.tabBtnActive]}
          onPress={() => setActiveTab('NOTES')}
        >
          <FileText size={16} color={activeTab === 'NOTES' ? '#fff' : '#64748b'} />
          <Text style={[styles.tabText, activeTab === 'NOTES' && styles.tabTextActive]}>
            Notas ({eventualities.length})
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.tabBtn, activeTab === 'AGROCUBE' && styles.tabBtnActive]}
          onPress={() => setActiveTab('AGROCUBE')}
        >
          <Container size={16} color={activeTab === 'AGROCUBE' ? '#fff' : '#64748b'} />
          <Text style={[styles.tabText, activeTab === 'AGROCUBE' && styles.tabTextActive]}>
            Deuda Agrocube
          </Text>
          {totalAgroDebt > 0 && (
            <View style={[styles.debtPill, activeTab === 'AGROCUBE' && { backgroundColor: '#ef4444' }]}>
              <Text style={styles.debtPillText}>{totalAgroDebt}</Text>
            </View>
          )}
        </TouchableOpacity>
      </View>

      {activeTab === 'NOTES' ? (
        <KeyboardAvoidingView 
          style={{ flex: 1 }} 
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={styles.searchContainer}>
            <View style={styles.searchBox}>
              <Search color="#94a3b8" size={20} />
              <TextInput
                style={styles.searchInput}
                placeholder="Buscar palabras clave..."
                placeholderTextColor="#94a3b8"
                value={searchQuery}
                onChangeText={setSearchQuery}
              />
            </View>
          </View>

          {loading ? (
            <View style={styles.centerBox}>
              <ActivityIndicator size="large" color="#3b82f6" />
            </View>
          ) : (
            <FlatList
              data={filteredEventualities}
              keyExtractor={item => item.id}
              renderItem={renderItem}
              contentContainerStyle={styles.listContent}
              ListEmptyComponent={() => (
                <View style={styles.emptyBox}>
                  <Text style={styles.emptyText}>No hay registros de eventualidades.</Text>
                </View>
              )}
            />
          )}

          <View style={styles.inputContainer}>
            <TextInput
              style={styles.noteInput}
              placeholder="Escribe una nueva nota o eventualidad..."
              placeholderTextColor="#94a3b8"
              multiline
              value={newNote}
              onChangeText={setNewNote}
            />
            <TouchableOpacity 
              style={[styles.saveBtn, !newNote.trim() && { backgroundColor: '#cbd5e1' }]} 
              onPress={handleSaveNote}
              disabled={!newNote.trim() || isSaving}
            >
              {isSaving ? <ActivityIndicator color="#fff" size="small" /> : <Plus color="#fff" size={24} />}
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      ) : (
        /* PESTAÑA DEUDA AGROCUBE (STOCK APARTE EXCLUSIVO DE AGROCUBE) */
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 16, paddingBottom: 50 }} showsVerticalScrollIndicator={false}>
          {/* RESUMEN SUPERIOR */}
          <View style={styles.summaryRow}>
            <View style={[styles.summaryCard, { borderColor: '#bfdbfe', backgroundColor: '#eff6ff' }]}>
              <Text style={[styles.summaryLabel, { color: '#1d4ed8' }]}>STOCK AGROCUBE</Text>
              <Text style={[styles.summaryValue, { color: '#1e3a8a' }]}>{totalAgroStock} <Text style={styles.summaryUnit}>uds</Text></Text>
            </View>
            <View style={[styles.summaryCard, totalAgroDebt > 0 ? { borderColor: '#fecaca', backgroundColor: '#fef2f2' } : { borderColor: '#bbf7d0', backgroundColor: '#f0fdf4' }]}>
              <Text style={[styles.summaryLabel, { color: totalAgroDebt > 0 ? '#b91c1c' : '#15803d' }]}>LES DEBEMOS</Text>
              <Text style={[styles.summaryValue, { color: totalAgroDebt > 0 ? '#dc2626' : '#16a34a' }]}>{totalAgroDebt} <Text style={styles.summaryUnit}>uds</Text></Text>
            </View>
          </View>

          <TouchableOpacity
            style={styles.addAgroBtn}
            onPress={() => {
              setNewItemName('BIDON 20L');
              setNewItemStock('');
              setNewItemDebt('0');
              setAddItemModalVisible(true);
            }}
          >
            <Plus color="#fff" size={18} />
            <Text style={styles.addAgroBtnText}>AGREGAR TIPO DE BIDÓN AGROCUBE</Text>
          </TouchableOpacity>

          {loading ? (
            <ActivityIndicator size="large" color="#2563eb" style={{ marginTop: 30 }} />
          ) : agrocubeItems.length === 0 ? (
            <View style={styles.emptyAgroBox}>
              <Container color="#94a3b8" size={40} />
              <Text style={styles.emptyAgroTitle}>Sin bidones registrados</Text>
              <Text style={styles.emptyAgroSub}>
                Tocá "Agregar tipo de bidón Agrocube" para cargar la cantidad inicial que tienen y llevar el control de préstamos y usos.
              </Text>
            </View>
          ) : (
            agrocubeItems.map((item) => {
              const stockQty = Number(item.stockAgrocube) || 0;
              const debtQty = Number(item.deudaH2O) || 0;
              return (
                <View key={item.id} style={styles.agroCard}>
                  <View style={styles.agroCardHeader}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                      <View style={styles.agroIconCircle}>
                        <Container color="#2563eb" size={18} />
                      </View>
                      <Text style={styles.agroCardTitle}>{item.name}</Text>
                    </View>

                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <TouchableOpacity
                        style={styles.iconActionBtn}
                        onPress={() => {
                          setEditModalItem(item);
                          setEditStockVal(String(stockQty));
                          setEditDebtVal(String(debtQty));
                          setEditReason('');
                        }}
                      >
                        <Edit2 size={15} color="#d97706" />
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.iconActionBtn, { backgroundColor: '#fef2f2', borderColor: '#fecaca' }]}
                        onPress={() => handleDelete(item.id, `el registro ${item.name}`)}
                      >
                        <Trash2 size={15} color="#ef4444" />
                      </TouchableOpacity>
                    </View>
                  </View>

                  <View style={styles.agroMetricsRow}>
                    <View style={styles.agroMetricBox}>
                      <Text style={styles.agroMetricLabel}>Stock de ellos</Text>
                      <Text style={styles.agroMetricVal}>{stockQty} uds</Text>
                    </View>
                    <View style={[styles.agroMetricBox, debtQty > 0 && { backgroundColor: '#fef2f2', borderColor: '#fecaca' }]}>
                      <Text style={[styles.agroMetricLabel, debtQty > 0 && { color: '#b91c1c' }]}>Deuda H2O (prestados)</Text>
                      <Text style={[styles.agroMetricVal, { color: debtQty > 0 ? '#dc2626' : '#16a34a' }]}>{debtQty} uds</Text>
                    </View>
                  </View>

                  {/* ACCIONES RÁPIDAS 2x2 */}
                  <View style={styles.agroBtnGrid}>
                    <TouchableOpacity
                      style={[styles.agroActionBtn, { backgroundColor: '#ecfdf5', borderColor: '#a7f3d0' }]}
                      onPress={() => { setActionModal({ item, mode: 'INGRESO' }); setActionQty(''); setActionNote(''); }}
                    >
                      <ArrowDownCircle size={15} color="#059669" />
                      <Text style={[styles.agroActionText, { color: '#065f46' }]}>+ Ingreso</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[styles.agroActionBtn, { backgroundColor: '#fef2f2', borderColor: '#fecaca' }]}
                      onPress={() => { setActionModal({ item, mode: 'PRESTAMO' }); setActionQty(''); setActionNote(''); }}
                    >
                      <ArrowUpCircle size={15} color="#dc2626" />
                      <Text style={[styles.agroActionText, { color: '#991b1b' }]}>Tomamos prestado</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[styles.agroActionBtn, { backgroundColor: '#eff6ff', borderColor: '#bfdbfe' }]}
                      onPress={() => { setActionModal({ item, mode: 'USADO_ELLOS' }); setActionQty(''); setActionNote(''); }}
                    >
                      <CheckCircle2 size={15} color="#2563eb" />
                      <Text style={[styles.agroActionText, { color: '#1e40af' }]}>Usado por ellos</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[styles.agroActionBtn, { backgroundColor: '#f5f3ff', borderColor: '#ddd6fe' }]}
                      onPress={() => { setActionModal({ item, mode: 'DEVOLUCION' }); setActionQty(''); setActionNote(''); }}
                    >
                      <RefreshCw size={15} color="#7c3aed" />
                      <Text style={[styles.agroActionText, { color: '#5b21b6' }]}>Devolvimos</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              );
            })
          )}

          {/* HISTORIAL DE MOVIMIENTOS AGROCUBE (DESPLEGABLE) */}
          {agrocubeMovements.length > 0 && (
            <View style={{ marginTop: 14 }}>
              <TouchableOpacity
                style={styles.historyToggle}
                onPress={() => setShowMovements(prev => !prev)}
                activeOpacity={0.75}
              >
                <Text style={styles.historyToggleTitle}>
                  Movimientos Agrocube ({agrocubeMovements.length})
                </Text>
                {showMovements ? <ChevronUp size={18} color="#475569" /> : <ChevronDown size={18} color="#475569" />}
              </TouchableOpacity>

              {showMovements && (
                <View style={{ marginTop: 8 }}>
                  {agrocubeMovements.slice(0, 40).map((mov) => {
                    const badge = getMoveBadge(mov.moveType);
                    const date = mov.createdAt?.toDate ? mov.createdAt.toDate() : new Date();
                    return (
                      <View key={mov.id} style={styles.moveCard}>
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                          <View style={{ backgroundColor: badge.bg, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 }}>
                            <Text style={{ fontSize: 10, fontWeight: '900', color: badge.color }}>{badge.label}</Text>
                          </View>
                          <Text style={{ fontSize: 10, color: '#94a3b8', fontWeight: '600' }}>
                            {date.toLocaleDateString('es-AR')} {date.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })}
                          </Text>
                        </View>
                        <Text style={{ fontSize: 14, fontWeight: '800', color: '#0f172a' }}>
                          {mov.itemName} — {mov.moveType === 'EDICION_MANUAL' ? `Stock: ${mov.resultingStock} | Deuda: ${mov.resultingDebt}` : `${mov.quantity} uds`}
                        </Text>
                        <Text style={{ fontSize: 11, color: '#475569', marginTop: 2 }}>
                          Saldo: Stock {mov.resultingStock ?? '-'} uds • Deuda {mov.resultingDebt ?? '-'} uds
                        </Text>
                        {mov.note ? <Text style={{ fontSize: 12, color: '#64748b', marginTop: 4, fontStyle: 'italic' }}>{mov.note}</Text> : null}
                        <Text style={{ fontSize: 10, color: '#94a3b8', marginTop: 4 }}>{mov.user}</Text>
                      </View>
                    );
                  })}
                </View>
              )}
            </View>
          )}
        </ScrollView>
      )}

      {/* MODAL 1: AGREGAR NUEVO TIPO DE BIDÓN AGROCUBE */}
      <Modal visible={addItemModalVisible} transparent animationType="fade" onRequestClose={() => setAddItemModalVisible(false)}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalBox}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Cargar Bidones Agrocube</Text>
              <TouchableOpacity onPress={() => setAddItemModalVisible(false)}>
                <X size={22} color="#64748b" />
              </TouchableOpacity>
            </View>

            <Text style={styles.modalLabel}>Formato rápido</Text>
            <View style={styles.chipRow}>
              {QUICK_BIDON_PRESETS.map(p => (
                <TouchableOpacity
                  key={p}
                  style={[styles.presetChip, newItemName === p && styles.presetChipActive]}
                  onPress={() => setNewItemName(p)}
                >
                  <Text style={[styles.presetChipText, newItemName === p && styles.presetChipTextActive]}>{p}</Text>
                </TouchableOpacity>
              ))}
            </View>

            <Text style={styles.modalLabel}>Nombre / Descripción</Text>
            <TextInput
              style={styles.modalInput}
              placeholder="Ej: BIDON 20L"
              value={newItemName}
              onChangeText={setNewItemName}
            />

            <Text style={styles.modalLabel}>Cantidad actual que tienen en planta</Text>
            <TextInput
              style={styles.modalInput}
              placeholder="Ej: 400"
              keyboardType="numeric"
              value={newItemStock}
              onChangeText={setNewItemStock}
            />

            <Text style={styles.modalLabel}>Deuda inicial H2O (opcional, 0 si no debemos)</Text>
            <TextInput
              style={styles.modalInput}
              placeholder="0"
              keyboardType="numeric"
              value={newItemDebt}
              onChangeText={setNewItemDebt}
            />

            <TouchableOpacity
              style={[styles.modalConfirmBtn, { backgroundColor: '#2563eb' }, savingAgrocube && { opacity: 0.6 }]}
              onPress={handleAddAgrocubeItem}
              disabled={savingAgrocube}
            >
              {savingAgrocube ? <ActivityIndicator color="#fff" size="small" /> : <Text style={styles.modalConfirmText}>Guardar</Text>}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* MODAL 2: ACCIÓN RÁPIDA (INGRESO / PRÉSTAMO / USADO POR ELLOS / DEVOLUCIÓN) */}
      <Modal visible={!!actionModal} transparent animationType="fade" onRequestClose={() => setActionModal(null)}>
        <View style={styles.modalOverlay}>
          {actionModal && (() => {
            const meta = getActionMeta(actionModal.mode);
            return (
              <View style={styles.modalBox}>
                <View style={styles.modalHeader}>
                  <Text style={[styles.modalTitle, { color: meta.color }]}>{meta.title}</Text>
                  <TouchableOpacity onPress={() => setActionModal(null)}>
                    <X size={22} color="#64748b" />
                  </TouchableOpacity>
                </View>

                <Text style={{ fontSize: 14, fontWeight: '800', color: '#0f172a', marginBottom: 4 }}>{actionModal.item.name}</Text>
                <Text style={{ fontSize: 12, color: '#64748b', marginBottom: 14 }}>{meta.desc}</Text>

                <Text style={styles.modalLabel}>Cantidad de bidones</Text>
                <TextInput
                  style={styles.modalInput}
                  placeholder="Ej: 50"
                  keyboardType="numeric"
                  value={actionQty}
                  onChangeText={setActionQty}
                  autoFocus
                />

                <Text style={styles.modalLabel}>Nota / Motivo (opcional)</Text>
                <TextInput
                  style={styles.modalInput}
                  placeholder="Ej: Usados para OE Action 20L"
                  value={actionNote}
                  onChangeText={setActionNote}
                />

                <TouchableOpacity
                  style={[styles.modalConfirmBtn, { backgroundColor: meta.color }, savingAgrocube && { opacity: 0.6 }]}
                  onPress={handleConfirmAction}
                  disabled={savingAgrocube}
                >
                  {savingAgrocube ? <ActivityIndicator color="#fff" size="small" /> : <Text style={styles.modalConfirmText}>{meta.btn}</Text>}
                </TouchableOpacity>
              </View>
            );
          })()}
        </View>
      </Modal>

      {/* MODAL 3: EDICIÓN DIRECTA DE STOCK Y DEUDA */}
      <Modal visible={!!editModalItem} transparent animationType="fade" onRequestClose={() => setEditModalItem(null)}>
        <View style={styles.modalOverlay}>
          {editModalItem && (
            <View style={styles.modalBox}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>Editar {editModalItem.name}</Text>
                <TouchableOpacity onPress={() => setEditModalItem(null)}>
                  <X size={22} color="#64748b" />
                </TouchableOpacity>
              </View>

              <Text style={styles.modalLabel}>Stock de Agrocube (uds)</Text>
              <TextInput
                style={styles.modalInput}
                keyboardType="numeric"
                value={editStockVal}
                onChangeText={setEditStockVal}
              />

              <Text style={styles.modalLabel}>Deuda H2O (prestados a devolver)</Text>
              <TextInput
                style={styles.modalInput}
                keyboardType="numeric"
                value={editDebtVal}
                onChangeText={setEditDebtVal}
              />

              <Text style={styles.modalLabel}>Motivo del ajuste (opcional)</Text>
              <TextInput
                style={styles.modalInput}
                placeholder="Ej: Conteo físico"
                value={editReason}
                onChangeText={setEditReason}
              />

              <TouchableOpacity
                style={[styles.modalConfirmBtn, { backgroundColor: '#d97706' }, savingAgrocube && { opacity: 0.6 }]}
                onPress={handleSaveDirectEdit}
                disabled={savingAgrocube}
              >
                {savingAgrocube ? <ActivityIndicator color="#fff" size="small" /> : <Text style={styles.modalConfirmText}>Guardar Cambios</Text>}
              </TouchableOpacity>
            </View>
          )}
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
    borderBottomWidth: 1, borderBottomColor: '#e2e8f0', elevation: 2,
  },
  backBtn: { padding: 5 },
  headerTitle: { fontSize: 18, fontWeight: '900', color: '#0f172a' },

  tabBar: {
    flexDirection: 'row',
    backgroundColor: '#fff',
    paddingHorizontal: 16,
    paddingVertical: 10,
    gap: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  tabBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: '#f1f5f9',
  },
  tabBtnActive: {
    backgroundColor: '#0f172a',
  },
  tabText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#64748b',
  },
  tabTextActive: {
    color: '#fff',
  },
  debtPill: {
    backgroundColor: '#ef4444',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 10,
  },
  debtPillText: {
    color: '#fff',
    fontSize: 10,
    fontWeight: '900',
  },
  
  searchContainer: {
    padding: 16,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f1f5f9',
    borderRadius: 12,
    paddingHorizontal: 12,
    height: 44,
  },
  searchInput: {
    flex: 1,
    marginLeft: 8,
    fontSize: 15,
    color: '#0f172a',
    outlineStyle: 'none'
  },
  
  listContent: {
    padding: 16,
    paddingBottom: 20,
  },
  noteCard: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    elevation: 1,
  },
  noteHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  noteUser: {
    fontSize: 12,
    fontWeight: '800',
    color: '#3b82f6',
  },
  noteText: {
    fontSize: 15,
    color: '#334155',
    lineHeight: 22,
    marginBottom: 12,
  },
  noteFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 12,
  },
  footerItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  footerText: {
    fontSize: 11,
    color: '#94a3b8',
    fontWeight: '600',
  },
  
  centerBox: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  emptyBox: {
    padding: 20,
    alignItems: 'center',
  },
  emptyText: {
    color: '#94a3b8',
    fontSize: 14,
    fontStyle: 'italic',
  },
  
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    padding: 16,
    backgroundColor: '#fff',
    borderTopWidth: 1,
    borderTopColor: '#e2e8f0',
    gap: 12,
  },
  noteInput: {
    flex: 1,
    backgroundColor: '#f1f5f9',
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 12,
    minHeight: 48,
    maxHeight: 120,
    fontSize: 15,
    color: '#0f172a',
    textAlignVertical: 'top',
    outlineStyle: 'none'
  },
  saveBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#10b981',
    justifyContent: 'center',
    alignItems: 'center',
  },

  // --- ESTILOS DEUDA AGROCUBE ---
  summaryRow: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 14,
  },
  summaryCard: {
    flex: 1,
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
  },
  summaryLabel: {
    fontSize: 10,
    fontWeight: '900',
    letterSpacing: 0.6,
    marginBottom: 4,
  },
  summaryValue: {
    fontSize: 24,
    fontWeight: '900',
  },
  summaryUnit: {
    fontSize: 13,
    fontWeight: '700',
  },
  addAgroBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#0f172a',
    paddingVertical: 14,
    borderRadius: 14,
    marginBottom: 16,
  },
  addAgroBtnText: {
    color: '#fff',
    fontSize: 13,
    fontWeight: '900',
    letterSpacing: 0.5,
  },
  emptyAgroBox: {
    alignItems: 'center',
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 28,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  emptyAgroTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#334155',
    marginTop: 10,
  },
  emptyAgroSub: {
    fontSize: 12,
    color: '#64748b',
    textAlign: 'center',
    marginTop: 6,
    lineHeight: 18,
  },
  agroCard: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 16,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    elevation: 1,
  },
  agroCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  agroIconCircle: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#eff6ff',
    justifyContent: 'center',
    alignItems: 'center',
  },
  agroCardTitle: {
    fontSize: 16,
    fontWeight: '900',
    color: '#0f172a',
  },
  iconActionBtn: {
    width: 32,
    height: 32,
    borderRadius: 8,
    backgroundColor: '#fffbeb',
    borderWidth: 1,
    borderColor: '#fde68a',
    justifyContent: 'center',
    alignItems: 'center',
  },
  agroMetricsRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 12,
  },
  agroMetricBox: {
    flex: 1,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 12,
    padding: 12,
  },
  agroMetricLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#64748b',
    marginBottom: 2,
  },
  agroMetricVal: {
    fontSize: 18,
    fontWeight: '900',
    color: '#0f172a',
  },
  agroBtnGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  agroActionBtn: {
    width: '48.5%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderRadius: 10,
    borderWidth: 1,
  },
  agroActionText: {
    fontSize: 12,
    fontWeight: '800',
  },
  historyToggle: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#fff',
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  historyToggleTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: '#334155',
  },
  moveCard: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 12,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },

  // --- MODALES ---
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'center',
    padding: 20,
  },
  modalBox: {
    backgroundColor: '#fff',
    borderRadius: 18,
    padding: 20,
    elevation: 8,
    maxWidth: 460,
    width: '100%',
    alignSelf: 'center',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '900',
    color: '#0f172a',
  },
  modalLabel: {
    fontSize: 12,
    fontWeight: '800',
    color: '#475569',
    marginBottom: 6,
    marginTop: 8,
  },
  modalInput: {
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    color: '#0f172a',
    fontWeight: '600',
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 4,
  },
  presetChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: '#f1f5f9',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  presetChipActive: {
    backgroundColor: '#2563eb',
    borderColor: '#2563eb',
  },
  presetChipText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#475569',
  },
  presetChipTextActive: {
    color: '#fff',
  },
  modalConfirmBtn: {
    marginTop: 18,
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
  },
  modalConfirmText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '900',
  },
});
