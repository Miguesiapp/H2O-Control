import React, { useState, useMemo } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ScrollView } from 'react-native';
import { ChevronDown, ChevronUp, ClipboardList, Clock, Calendar } from 'lucide-react-native';

const getOrderDateObj = (order) => {
  const ts = order?.createdAt || order?.finalizedAt || order?.lastUpdated || order?.data?.fechaCreacion;
  if (ts && typeof ts.toDate === 'function') return ts.toDate();
  if (ts && typeof ts.seconds === 'number') return new Date(ts.seconds * 1000);
  if (ts instanceof Date) return ts;
  if (typeof ts === 'string' || typeof ts === 'number') {
    const parsed = new Date(ts);
    if (!isNaN(parsed.getTime())) return parsed;
  }
  return new Date();
};

const getMonthMeta = (dateObj) => {
  const title = dateObj
    .toLocaleString('es-ES', { month: 'long', year: 'numeric' })
    .toUpperCase();
  const sortKey = dateObj.getFullYear() * 12 + dateObj.getMonth();
  return { title, sortKey };
};

const isActiveOrder = (order) => {
  const st = (order?.status || '').toUpperCase().trim();
  return st === 'ENVIADO' || st === 'EN_PROCESO';
};

export default function OrdersMonthlyList({
  orders = [],
  searchQuery = '',
  renderOrderCard,
  emptyText = 'No hay órdenes registradas.',
  accentColor = '#3b82f6',
}) {
  // Mes en curso actual: se abre automáticamente y al cambiar de mes el anterior queda cerrado
  const currentMonthTitle = useMemo(() => getMonthMeta(new Date()).title, []);

  // Acordeón exclusivo: solo un mes abierto a la vez (por defecto el mes en curso)
  const [expandedMonth, setExpandedMonth] = useState(currentMonthTitle);

  const isSearching = searchQuery.trim().length > 0;

  const { activeOrders, monthlySections } = useMemo(() => {
    const active = [];
    const grouped = {};

    orders.forEach((order) => {
      if (isActiveOrder(order)) {
        active.push(order);
      } else {
        const dateObj = getOrderDateObj(order);
        const { title, sortKey } = getMonthMeta(dateObj);
        if (!grouped[title]) {
          grouped[title] = { title, sortKey, data: [] };
        }
        grouped[title].data.push(order);
      }
    });

    // Activas: primero EN_PROCESO (aceptadas / pendientes de finalización) y luego ENVIADO, más recientes arriba
    active.sort((a, b) => {
      const rank = (s) => (s === 'EN_PROCESO' ? 0 : 1);
      const rDiff = rank(a.status) - rank(b.status);
      if (rDiff !== 0) return rDiff;
      return getOrderDateObj(b).getTime() - getOrderDateObj(a).getTime();
    });

    // Meses cerrados: orden cronológico descendente (mes más reciente primero)
    const sections = Object.values(grouped).sort((a, b) => b.sortKey - a.sortKey);
    sections.forEach((sec) => {
      sec.data.sort((a, b) => getOrderDateObj(b).getTime() - getOrderDateObj(a).getTime());
    });

    return { activeOrders: active, monthlySections: sections };
  }, [orders]);

  const handleToggleMonth = (monthTitle) => {
    setExpandedMonth((prev) => (prev === monthTitle ? null : monthTitle));
  };

  if (orders.length === 0) {
    return (
      <View style={styles.emptyBox}>
        <ClipboardList color="#cbd5e1" size={48} />
        <Text style={styles.emptyText}>
          {isSearching ? 'No se encontraron órdenes para esa búsqueda.' : emptyText}
        </Text>
      </View>
    );
  }

  return (
    <ScrollView
      maximumZoomScale={1}
      showsVerticalScrollIndicator={false}
      contentContainerStyle={styles.scrollContent}
      keyboardShouldPersistTaps="handled"
    >
      {/* 1. ÓRDENES ACTIVAS (ENVIADAS Y ACEPTADAS / EN PROCESO) */}
      {activeOrders.length > 0 && (
        <View style={styles.activeSection}>
          <View style={styles.sectionHeaderRow}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Clock color={accentColor} size={15} />
              <Text style={[styles.blockTitle, { color: accentColor }]}>
                ENVIADAS Y EN PROCESO
              </Text>
            </View>
            <View style={[styles.countPill, { backgroundColor: accentColor }]}>
              <Text style={styles.countPillText}>{activeOrders.length}</Text>
            </View>
          </View>

          {activeOrders.map((item) => (
            <View key={item.id}>{renderOrderCard(item)}</View>
          ))}
        </View>
      )}

      {/* 2. ÓRDENES FINALIZADAS / CERRADAS AGRUPADAS POR MES (ACORDEÓN EXCLUSIVO) */}
      {monthlySections.length > 0 && (
        <View style={styles.historySection}>
          <View style={styles.sectionHeaderRow}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Calendar color="#64748b" size={15} />
              <Text style={styles.blockTitle}>HISTORIAL POR MES</Text>
            </View>
            <Text style={styles.hintText}>
              {isSearching ? 'Resultados filtrados' : 'Tocá un mes para desplegar'}
            </Text>
          </View>

          {monthlySections.map((section) => {
            const isCurrentMonth = section.title === currentMonthTitle;
            const isExpanded = isSearching ? true : expandedMonth === section.title;

            return (
              <View key={section.title} style={styles.monthContainer}>
                <TouchableOpacity
                  style={[
                    styles.monthHeader,
                    isExpanded && { borderColor: accentColor, backgroundColor: '#f8fafc' },
                  ]}
                  activeOpacity={0.75}
                  onPress={() => handleToggleMonth(section.title)}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                    <Text style={styles.monthTitle}>{section.title}</Text>
                    {isCurrentMonth && (
                      <View style={[styles.currentBadge, { backgroundColor: `${accentColor}18` }]}>
                        <Text style={[styles.currentBadgeText, { color: accentColor }]}>EN CURSO</Text>
                      </View>
                    )}
                  </View>

                  <View style={styles.monthRight}>
                    <Text style={styles.monthCountText}>
                      {section.data.length} {section.data.length === 1 ? 'orden' : 'órdenes'}
                    </Text>
                    {isExpanded ? (
                      <ChevronUp color={accentColor} size={20} />
                    ) : (
                      <ChevronDown color="#64748b" size={20} />
                    )}
                  </View>
                </TouchableOpacity>

                {isExpanded && (
                  <View style={styles.monthBody}>
                    {section.data.map((item) => (
                      <View key={item.id}>{renderOrderCard(item)}</View>
                    ))}
                  </View>
                )}
              </View>
            );
          })}
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    paddingBottom: 50,
  },
  emptyBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 50,
    backgroundColor: '#fff',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  emptyText: {
    marginTop: 12,
    fontSize: 13,
    color: '#94a3b8',
    fontWeight: '600',
    textAlign: 'center',
    paddingHorizontal: 20,
  },
  activeSection: {
    marginBottom: 18,
  },
  historySection: {
    marginBottom: 10,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
    paddingHorizontal: 2,
  },
  blockTitle: {
    fontSize: 12,
    fontWeight: '900',
    color: '#475569',
    letterSpacing: 0.6,
  },
  hintText: {
    fontSize: 11,
    color: '#94a3b8',
    fontWeight: '600',
  },
  countPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
  },
  countPillText: {
    color: '#fff',
    fontSize: 11,
    fontWeight: '900',
  },
  monthContainer: {
    marginBottom: 10,
  },
  monthHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#fff',
    paddingHorizontal: 15,
    paddingVertical: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    elevation: 1,
    shadowColor: '#000',
    shadowOpacity: 0.04,
    shadowRadius: 4,
  },
  monthTitle: {
    fontSize: 14,
    fontWeight: '900',
    color: '#0f172a',
    letterSpacing: 0.4,
  },
  currentBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  currentBadgeText: {
    fontSize: 9,
    fontWeight: '900',
    letterSpacing: 0.5,
  },
  monthRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  monthCountText: {
    fontSize: 12,
    color: '#64748b',
    fontWeight: '700',
  },
  monthBody: {
    paddingTop: 10,
    paddingHorizontal: 4,
  },
});
