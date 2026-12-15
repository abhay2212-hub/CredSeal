// Plain helpers (kept out of component files so hot-reload stays stable)
const LABELS = {
  name: "Holder",
  degree: "Degree",
  major: "Programme",
  gpa: "Grade",
  graduationDate: "Awarded on",
  studentId: "Student ID",
  dateOfBirth: "Date of birth",
  licenseEligible: "Licensing eligible",
};
export const fieldLabel = (k) => LABELS[k] || k.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase());
