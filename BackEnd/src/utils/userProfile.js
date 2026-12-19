const { parentName } = require("./parentName");

const getParentDisplayName = (user) => parentName(user?.parentProfile?.fullName) ||
  user?.parentProfile?.displayName?.trim() || null;

// Display name/avatar of a User, whichever embedded profile its role uses
const getDisplayProfile = (user) => {
  if (!user) return { fullName: null, avatarUrl: null };
  if (user.role === "PARENT") return { fullName: getParentDisplayName(user), avatarUrl: user.parentProfile?.avatarUrl || null };
  const profile = user.studentProfile || user.teacherProfile || user.sponsorProfile || user.parentProfile || user.verifierProfile || {};
  const fullName =
    profile.fullName || profile.representativeName || profile.organizationName || (user.role === "ADMIN" ? "Admin" : null);
  return { fullName, avatarUrl: profile.avatarUrl || null };
};

const PROFILE_SELECT = "email role status studentProfile teacherProfile.fullName teacherProfile.avatarUrl sponsorProfile parentProfile verifierProfile.fullName verifierProfile.avatarUrl";

const toUserSummary = (user) =>
  user ? { id: user._id.toString(), role: user.role, ...getDisplayProfile(user) } : null;

module.exports = { getDisplayProfile, getParentDisplayName, toUserSummary, PROFILE_SELECT };
