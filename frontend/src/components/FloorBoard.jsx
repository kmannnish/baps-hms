import React, { useMemo, useState } from 'react';
import { DoorOpen, Users, Snowflake, Wind, BedDouble, Building2 } from 'lucide-react';

/**
 * FloorBoard
 *
 * Reads like a physical building directory: floors as tabs, rooms as
 * labeled slots on a wall rather than SaaS cards. Status colors:
 *   ready       -> sage green
 *   in_transit  -> clay orange
 *   occupied    -> brick red
 *   luggage     -> muted gold (cloak/luggage room)
 *
 * props.floors: [{ id, name, rooms: [{ id, roomNumber, roomType, status, guestName, checkoutTime }] }]
 * props.onSelectRoom: (room) => void
 */
const STATUS_STYLES = {
  ready:       { bg: '#4A6D5C', label: 'Ready' },
  in_transit:  { bg: '#4A6D5C', label: 'Ready' },
  occupied:    { bg: '#8C3B3B', label: 'Occupied' },
  maintenance: { bg: '#6B7280', label: 'Maintenance' },
};

function getRoomTypeVisual(room) {
  const n = String(room?.roomType || room?.name || '').toLowerCase();
  if (room?.isHall || n.includes('hall')) {
    return {
      Icon: Building2,
      pill: 'bg-[#B8792F]/15 text-[#8A5414] border-[#B8792F]/35',
      tint: 'bg-[#FBF6EC]',
    };
  }
  if (room?.isShared || n.includes('dorm')) {
    return {
      Icon: BedDouble,
      pill: 'bg-indigo-50 text-indigo-700 border-indigo-200',
      tint: 'bg-[#F8F7FC]',
    };
  }
  if (n.includes('non')) {
    return {
      Icon: Wind,
      pill: 'bg-amber-50 text-amber-800 border-amber-200',
      tint: 'bg-[#FCF9F2]',
    };
  }
  if (n.includes('ac')) {
    return {
      Icon: Snowflake,
      pill: 'bg-sky-50 text-sky-700 border-sky-200',
      tint: 'bg-[#F4F9FC]',
    };
  }
  return {
    Icon: DoorOpen,
    pill: 'bg-[#2B1610]/5 text-[#2B1610]/70 border-[#2B1610]/15',
    tint: 'bg-[#F8F4EC]',
  };
}

function RoomSlot({ room, onSelectRoom }) {
  const isPartial = room.isShared && room.occupiedCount > 0 && room.occupiedCount < (room.bedCount || 1);
  const style = isPartial
    ? { bg: '#C77A34', label: `${room.occupiedCount}/${room.bedCount} ${room.isHall ? 'pax' : 'beds'}` }
    : (STATUS_STYLES[room.status] ?? STATUS_STYLES.ready);
  const isOverstayWarning = room.status === 'occupied' && room.checkoutTime && new Date(room.checkoutTime) < new Date();
  const unit = room.isHall ? 'pax' : 'beds';
  const tv = getRoomTypeVisual(room);
  const TypeIcon = tv.Icon;
  return (
    <button
      onClick={() => onSelectRoom?.(room)}
      className={`relative flex flex-col items-start gap-1.5 border ${tv.tint} px-3 py-3 text-left hover:border-[#2B1610]/30 transition-colors ${
        isOverstayWarning ? 'border-[#8C3B3B] ring-2 ring-[#8C3B3B] animate-pulse' : 'border-[#2B1610]/10'
      }`}
      style={{ borderLeft: `4px solid ${style.bg}` }}
    >
      <div className="flex w-full items-center justify-between gap-2">
        <span className="font-serif text-lg text-[#2B1610]">{room.roomNumber}</span>
        {room.isShared && (
          <span className="text-[10px] px-1.5 py-0.5 bg-[#2B1610]/5 text-[#2B1610]/60">
            {room.occupiedCount || 0}/{room.bedCount || 1} {unit}
          </span>
        )}
      </div>
      <span className={`inline-flex items-center gap-1 border px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide ${tv.pill}`}>
        <TypeIcon className="w-3 h-3 shrink-0" />
        {room.roomType}
      </span>
      <div className="flex items-center gap-1.5 mt-0.5">
        <span
          className="inline-block w-2 h-2 rounded-full"
          style={{ backgroundColor: style.bg }}
        />
        <span className="text-xs text-[#2B1610]/60">
          {room.isShared && room.status !== 'maintenance' && !isPartial
            ? (room.occupiedCount >= (room.bedCount || 1) ? 'Full' : `Ready (${(room.bedCount || 1) - (room.occupiedCount || 0)} free)`)
            : style.label}
        </span>
      </div>
      {room.activeGuests?.length > 1 ? (
        <span className="text-xs text-[#2B1610]/50 truncate w-full">{room.activeGuests.length} active bookings</span>
      ) : room.guestName ? (
        <span className="text-xs text-[#2B1610]/50 truncate w-full">{room.guestName}</span>
      ) : null}
      {isOverstayWarning && (
        <span className="text-[10px] text-[#8C3B3B] font-medium mt-0.5">Overstay warning</span>
      )}
    </button>
  );
}

function countRooms(rooms = []) {
  const c = { ready: 0, occupied: 0, maintenance: 0 };
  rooms.forEach((r) => {
    const key = r.status === 'in_transit' ? 'ready' : r.status;
    c[key] = (c[key] ?? 0) + 1;
  });
  return c;
}

export default function FloorBoard({ floors = [], onSelectRoom }) {
  // 'ALL' is a virtual tab shown first: the whole building on one screen for a
  // fast glance. Selecting a real floor id narrows to that floor (the original
  // behaviour). Defaulting to 'ALL' makes the quick overview the landing view.
  const [activeFloorId, setActiveFloorId] = useState('ALL');
  const [activeTypeFilter, setActiveTypeFilter] = useState('ALL');
  const isAll = activeFloorId === 'ALL';

  const activeFloor = useMemo(
    () => floors.find((f) => f.id === activeFloorId) ?? floors[0],
    [floors, activeFloorId]
  );

  // Counts scope to whatever is on screen: the whole building in the All view,
  // otherwise just the selected floor.
  const scopedRooms = useMemo(
    () => (isAll ? floors.flatMap((f) => f.rooms || []) : activeFloor?.rooms || []),
    [isAll, floors, activeFloor]
  );

  const counts = useMemo(() => countRooms(scopedRooms), [scopedRooms]);

  // Availability grouped by Room Type so Reception can see free rooms per type at a glance.
  const byRoomType = useMemo(() => {
    const map = new Map();
    scopedRooms.forEach((r) => {
      const name = r.roomType || 'Other';
      if (!map.has(name)) {
        map.set(name, {
          name,
          total: 0,
          ready: 0,
          occupied: 0,
          isShared: !!r.isShared,
          isHall: !!r.isHall,
          freeBeds: 0,
          visual: getRoomTypeVisual(r),
        });
      }
      const g = map.get(name);
      g.total += 1;
      if (r.status === 'occupied') {
        g.occupied += 1;
      } else if (r.status !== 'maintenance') {
        g.ready += 1;
        if (r.isShared) {
          g.freeBeds += Math.max(0, (r.bedCount || 1) - (r.occupiedCount || 0));
        }
      }
    });
    return [...map.values()];
  }, [scopedRooms]);

  return (
    <div className="bg-[#F8F4EC]">
      <div className="flex items-center gap-2 mb-4">
        <DoorOpen className="w-4 h-4 text-[#B8792F]" strokeWidth={1.75} />
        <h3 className="font-serif text-lg text-[#2B1610]">Building board</h3>
      </div>

      {/* Floor tabs — "All floors" first for a one-screen overview, then each floor */}
      <div className="flex gap-5 sm:gap-6 border-b border-[#2B1610]/15 mb-5 overflow-x-auto no-scrollbar">
        <button
          onClick={() => setActiveFloorId('ALL')}
          className={`pb-3 text-sm transition-colors border-b-2 -mb-px whitespace-nowrap shrink-0 ${
            isAll
              ? 'border-[#B8792F] text-[#2B1610]'
              : 'border-transparent text-[#2B1610]/40 hover:text-[#2B1610]/70'
          }`}
        >
          All floors
        </button>
        {floors.map((floor) => (
          <button
            key={floor.id}
            onClick={() => setActiveFloorId(floor.id)}
            className={`pb-3 text-sm transition-colors border-b-2 -mb-px whitespace-nowrap shrink-0 ${
              !isAll && activeFloor?.id === floor.id
                ? 'border-[#B8792F] text-[#2B1610]'
                : 'border-transparent text-[#2B1610]/40 hover:text-[#2B1610]/70'
            }`}
          >
            {floor.name}
          </button>
        ))}
      </div>

      {/* Status legend / counts (scoped to the current view) */}
      <div className="flex flex-wrap gap-4 mb-3 text-xs text-[#2B1610]/60">
        {Object.entries(STATUS_STYLES).filter(([key]) => key !== 'in_transit').map(([key, s]) => (
          <div key={key} className="flex items-center gap-1.5">
            <span className="inline-block w-2 h-2 rounded-full" style={{ backgroundColor: s.bg }} />
            {s.label} · {counts[key] ?? 0}
          </div>
        ))}
      </div>

      {/* 1-Tap Room-Type Filter Pills + Availability */}
      {byRoomType.length > 0 && (
        <div className="flex flex-wrap gap-2 mb-5">
          <button
            type="button"
            onClick={() => setActiveTypeFilter('ALL')}
            className={`border px-2.5 py-1 text-xs transition-colors ${
              activeTypeFilter === 'ALL'
                ? 'border-[#2B1610] bg-[#2B1610] text-[#F8F4EC]'
                : 'border-[#2B1610]/15 bg-white/70 text-[#2B1610]/70 hover:border-[#2B1610]/30'
            }`}
          >
            All types ({scopedRooms.length})
          </button>
          {byRoomType.map((rt) => {
            const Icon = rt.visual.Icon;
            const active = activeTypeFilter === rt.name;
            return (
              <button
                type="button"
                key={rt.name}
                onClick={() => setActiveTypeFilter(active ? 'ALL' : rt.name)}
                className={`border px-2.5 py-1 text-xs flex items-center gap-1.5 transition-all ${
                  active
                    ? 'border-[#2B1610] ring-1 ring-[#2B1610] bg-white'
                    : 'border-[#2B1610]/15 bg-white/70 hover:border-[#2B1610]/35'
                }`}
              >
                <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 border text-[10px] font-medium ${rt.visual.pill}`}>
                  <Icon className="w-3 h-3" /> {rt.name}
                </span>
                <span className={rt.ready > 0 ? 'text-[#4A6D5C] font-medium' : 'text-[#8C3B3B] font-medium'}>
                  {rt.ready}/{rt.total} ready
                </span>
                {rt.isShared && rt.freeBeds > 0 && (
                  <span className="text-[11px] text-[#2B1610]/50">({rt.freeBeds} free)</span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Rooms — every floor stacked in the All view, otherwise just the active floor */}
      {isAll ? (
        <div className="space-y-6">
          {floors.map((floor) => {
            const allFloorRooms = floor.rooms || [];
            const rooms = activeTypeFilter === 'ALL'
              ? allFloorRooms
              : allFloorRooms.filter((r) => (r.roomType || 'Other') === activeTypeFilter);
            if (activeTypeFilter !== 'ALL' && rooms.length === 0) return null;
            return (
              <div key={floor.id}>
                <div className="flex items-baseline justify-between mb-2 border-b border-[#2B1610]/10 pb-1">
                  <h4 className="font-serif text-base text-[#2B1610]">{floor.name}</h4>
                  <span className="text-[11px] text-[#2B1610]/40">
                    {rooms.length} room{rooms.length === 1 ? '' : 's'}
                  </span>
                </div>
                {rooms.length ? (
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3">
                    {rooms.map((room) => (
                      <RoomSlot key={room.id} room={room} onSelectRoom={onSelectRoom} />
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-[#2B1610]/40 py-2">No rooms configured on this floor yet.</p>
                )}
              </div>
            );
          })}
          {!floors.length && (
            <div className="flex items-center gap-2 text-[#2B1610]/40 text-sm py-8">
              <Users className="w-4 h-4" /> No floors configured yet.
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3">
          {(activeTypeFilter === 'ALL'
            ? (activeFloor?.rooms || [])
            : (activeFloor?.rooms || []).filter((r) => (r.roomType || 'Other') === activeTypeFilter)
          ).map((room) => (
            <RoomSlot key={room.id} room={room} onSelectRoom={onSelectRoom} />
          ))}
          {!activeFloor?.rooms.length && (
            <div className="col-span-full flex items-center gap-2 text-[#2B1610]/40 text-sm py-8">
              <Users className="w-4 h-4" />
              No rooms configured on this floor yet.
            </div>
          )}
        </div>
      )}

      <div className="flex items-center gap-2 mt-5 text-xs text-[#2B1610]/40">
        <DoorOpen className="w-3.5 h-3.5" />
        Tap a room to check in, check out, or update its status.
      </div>
    </div>
  );
}
