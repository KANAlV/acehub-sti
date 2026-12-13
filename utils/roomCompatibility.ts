export interface RoomWithType {
  room_type: string | null;
}

export function filterRoomsByRequiredComponentType<T extends RoomWithType>(
  componentType: "LECTURE" | "LABORATORY",
  rooms: readonly T[],
  requiredLabTypeId?: string | null,
  lectureRoomTypeId?: string | null,
): T[] {
  const requiredRoomTypeId =
    componentType === "LECTURE" ? lectureRoomTypeId : requiredLabTypeId;
  if (!requiredRoomTypeId) return [];

  return rooms.filter((room) => room.room_type === requiredRoomTypeId);
}

export function filterRoomsByComponentType<T extends RoomWithType>(
  componentType: "LECTURE" | "LABORATORY",
  rooms: readonly T[],
  requiredLabTypeId?: string | null,
  lectureRoomTypeId?: string | null,
): T[] {
  if (componentType === "LABORATORY") {
    if (!requiredLabTypeId) return [];
    return rooms.filter((room) => room.room_type === requiredLabTypeId);
  }

  const availableRooms = rooms.filter((room) => {
    if (lectureRoomTypeId) {
      return room.room_type === lectureRoomTypeId;
    }
    return room.room_type !== requiredLabTypeId;
  });

  return availableRooms.length > 0
    ? availableRooms
    : rooms.filter((room) =>
        requiredLabTypeId ? room.room_type !== requiredLabTypeId : true,
      );
}
