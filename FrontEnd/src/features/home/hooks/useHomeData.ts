import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { classDiscoveryService } from "../../../services/classDiscovery.service";
import { catalogKeys, catalogService } from "../../../services/catalog.service";
import { campaignKeys, campaignService } from "../../../services/campaign.service";
import type { ClassDiscoveryItem, FilterState } from "../../../types/classDiscovery";
import type { Category, ClassItem } from "../../../types/home";

const HOME_STALE_TIME = 1000 * 60 * 2;
const HOME_CATEGORY_LIMIT = 4;
const THPT_GRADES = new Set(["GRADE_10", "GRADE_11", "GRADE_12", "UNIVERSITY_EXAM_PREP"]);
const THCS_GRADES = new Set(["GRADE_6", "GRADE_7", "GRADE_8", "GRADE_9"]);

const baseFilters: FilterState = {
  search: "",
  gradeLevels: [],
  classTypes: [],
  timeOfDay: [],
  statuses: ["OPEN"],
  // Backend keeps approved public classes, including upcoming registration, ranked before paging.
  sort: "recommended",
  page: 1,
  pageSize: 100,
};

/** "Lớp học đề xuất": top classes, already limited and capped per teacher by the Backend. */
export function useHomeRecommendedClasses() {
  return useQuery({
    queryKey: ["home", "recommendedClasses"],
    queryFn: () => classDiscoveryService.fetchRecommendedClasses(),
    staleTime: HOME_STALE_TIME,
  });
}

/** Approved open classes (best recommendation first): shared by Home sections and teacher stats. */
export function useHomeOpenClasses() {
  return useQuery({
    queryKey: ["home", "openClasses"],
    queryFn: async () => (await classDiscoveryService.fetchClasses(baseFilters)).items,
    staleTime: HOME_STALE_TIME,
  });
}

export function useHomeFreeClasses(limit = 4) {
  return useQuery({
    queryKey: ["home", "freeClasses", limit],
    queryFn: async () =>
      (await classDiscoveryService.fetchClasses({ ...baseFilters, classTypes: ["FREE"], pageSize: limit })).items,
    staleTime: HOME_STALE_TIME,
  });
}

/** Shares one public class pool across Home sections and avoids repeating recommendation cards. */
export function useHomeDistinctClassSections() {
  const { data: classes = [], isLoading: classesLoading } = useHomeOpenClasses();
  const { data: recommended = [], isLoading: recommendationsLoading } = useHomeRecommendedClasses();

  const sections = useMemo(() => {
    const recommendedIds = new Set(recommended.map((item) => item.id));
    const remaining = classes.filter((item) => !recommendedIds.has(item.id));
    const thpt = remaining.filter((item) => item.gradeLevel !== null && THPT_GRADES.has(item.gradeLevel));
    const thcs = remaining.filter((item) => item.gradeLevel !== null && THCS_GRADES.has(item.gradeLevel));

    // Keep the first four classes in each visible section distinct from the free section where possible.
    const reservedForGradeSections = new Set(
      [...thpt.slice(0, HOME_CATEGORY_LIMIT), ...thcs.slice(0, HOME_CATEGORY_LIMIT)].map((item) => item.id)
    );
    const freePool = remaining.filter((item) => item.classType === "FREE");
    const distinctFree = freePool.filter((item) => !reservedForGradeSections.has(item.id)).slice(0, HOME_CATEGORY_LIMIT);
    if (distinctFree.length < HOME_CATEGORY_LIMIT) {
      const selectedIds = new Set(distinctFree.map((item) => item.id));
      distinctFree.push(
        ...freePool
          .filter((item) => !selectedIds.has(item.id))
          .slice(0, HOME_CATEGORY_LIMIT - distinctFree.length)
      );
    }

    return { thpt, thcs, free: distinctFree };
  }, [classes, recommended]);

  return {
    ...sections,
    isLoading: classesLoading || recommendationsLoading,
  };
}

export function useHomeFeaturedTeachers(limit = 4) {
  return useQuery({
    queryKey: catalogKeys.teachers({ featured: true, limit }),
    queryFn: () => catalogService.getTeachers(true, limit),
    staleTime: HOME_STALE_TIME,
  });
}

export function useHomeCategories() {
  return useQuery({
    queryKey: catalogKeys.categories(),
    queryFn: async (): Promise<Category[]> => {
      const categories = await catalogService.getCategories();
      return categories.map((category) => ({
        id: category.id,
        title: category.name,
        badge: null,
        badgeColor: null,
        icon: "",
        groups: category.subjects.length > 0 ? [{ name: "MÔN HỌC", subjects: category.subjects }] : [],
      }));
    },
    staleTime: 1000 * 60 * 10,
  });
}

export function useHomeCampaigns() {
  return useQuery({
    queryKey: campaignKeys.list({ status: "OPEN_FOR_FUNDING", pageSize: 20 }),
    queryFn: () => campaignService.listCampaigns({ status: "OPEN_FOR_FUNDING", pageSize: 20 }),
    staleTime: HOME_STALE_TIME,
  });
}

export function toHomeClassItem(item: ClassDiscoveryItem): ClassItem {
  return {
    id: item.id,
    tag: item.gradeLevel ? item.gradeLabel : item.subjectName || item.courseTitle || "Lớp live",
    title: item.className,
    teacher: item.teacherName,
    // Home ranking responses carry the teacher's real rating; other lists keep the class rating
    rating: item.teacherRatingAverage ?? item.ratingAverage,
    ratingCount: item.teacherRatingCount ?? item.ratingCount,
    sessionsCount: `Tối đa ${item.capacity} HS`,
    price: item.price,
    image: item.coverImage,
    startDate: item.startDate,
    enrollmentStart: item.enrollmentStart,
    schedule: item.scheduleText,
    seatsLeft: item.seatsLeft,
    capacity: item.capacity,
    confirmedCount: item.confirmedCount,
    minimumEnrollment: item.minimumEnrollment,
  };
}

export function getInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "GV";
  const picked = words.length === 1 ? [words[0]] : [words[words.length - 2], words[words.length - 1]];
  return picked.map((w) => w.charAt(0).toUpperCase()).join("");
}
