import type { QueryClient } from "@tanstack/react-query";

export function purgeParentLearningCache(client: QueryClient, viewerId: string | undefined, studentId: string) {
  client.removeQueries({ predicate: ({ queryKey: key }) => {
    switch (key[0]) {
      case "learning-progress":
      case "learning-costs":
        return key[1] === viewerId && key[2] === studentId;
      case "assignments":
      case "assessments":
      case "session-evaluations":
        return key[1] === "parent" && key[2] === studentId;
      case "gradebook":
        return key[1] === "parent-class" && key[2] === viewerId && key[3] === studentId;
      case "learning":
        return (key[1] === "overview" && key[3] === viewerId && key[4] === studentId) ||
          (key[1] === "lesson" && key[2] === viewerId && key[4] === studentId);
      case "sessions":
        return key[1] === "materials" && key[3] === viewerId && key[4] === studentId;
      case "family":
        return key[1] === viewerId && ["child", "progress", "schedule"].includes(String(key[2])) && key[3] === studentId;
      default:
        return false;
    }
  } });
}
