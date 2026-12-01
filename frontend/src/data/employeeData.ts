export interface EmploymentRecord {
  id: string; company: string; industry: string; country: string;
  designation: string; department: string; employmentType: string;
  joiningDate: string; leavingDate: string; experience: string;
  salary: string; responsibilities: string; projects: string;
  reasonLeaving: string; reportingManager: string;
}
export interface EducationRecord {
  id: string; degree: string; course: string; specialization: string;
  institution: string; university: string; country: string;
  grade: string; passingYear: string; duration: string;
}
export interface QualificationRecord {
  id: string; courseName: string; category: string; institute: string;
  certificateNo: string; startDate: string; completionDate: string;
  expiryDate: string; trainerName: string; hours: number;
  result: string; remarks: string;
}
export interface SkillRecord { name: string; rating: number; category: string; }
export interface DocumentRecord {
  id: string; type: string; name: string; uploadDate: string; expiryDate: string; size: string;
  dataUrl?: string;
}
export interface PerformanceRecord {
  id: string; year: number; kpiScore: number; technical: number; discipline: number;
  attendance: number; safety: number; leadership: number; teamwork: number;
  problemSolving: number; innovation: number; promotionRecommended: boolean; comments: string;
}
export interface AttendanceSummary {
  workingDays: number; present: number; absent: number; leave: number;
  lateEntry: number; earlyExit: number; overtime: number;
  monthly: { month: string; present: number; absent: number; leave: number }[];
}
export interface LeaveRecord {
  id: string; type: string; from: string; to: string; days: number;
  status: 'approved' | 'rejected' | 'pending'; reason: string; approvedBy: string;
}
export interface TrainingRecord {
  id: string; name: string; type: string; mode: 'Internal' | 'External';
  trainer: string; date: string; duration: string; result: string; remarks: string;
}
export interface PromotionRecord {
  id: string; effectiveDate: string; prevDesignation: string; newDesignation: string;
  prevGrade: string; newGrade: string; prevSalary: string; newSalary: string;
  incrementPct: number; reason: string; approvedBy: string;
}
export interface ClearanceItem { item: string; completed: boolean; }
export interface ResignationDetails {
  resignationDate: string; noticePeriod: string; lastWorkingDate: string;
  submittedTo: string; approvedBy: string; approvalDate: string;
  exitInterviewDate: string; exitInterviewNotes: string; reason: string;
  employeeRemarks: string; managerComments: string; hrComments: string;
  rootCause: string; lessonsLearned: string; retentionActions: string;
  clearance: ClearanceItem[];
}
export interface FullEmployee {
  id: string; empId: string; name: string; photo: string;
  designation: string; department: string; section: string;
  reportingManager: string; employeeType: string; grade: string;
  nationality: string; dateOfBirth: string; gender: string;
  bloodGroup: string; maritalStatus: string;
  indiaPhone: string; uaePhone: string; companyPhone: string;
  personalEmail: string; companyEmail?: string;
  currentAddress: string; permanentAddress: string;
  emergencyContactPerson: string; emergencyContactNumber: string;
  emiratesId: string; passportNo: string; visaExpiry: string; passportExpiry: string;
  joiningDate: string; yearsOfExperience: number;
  status: 'active' | 'on_leave' | 'suspended' | 'resigned' | 'not_joined';
  shift?: '' | 'A' | 'B' | 'C' | 'G';   // Manpower shift planning; '' / missing = default
  employmentHistory: EmploymentRecord[];
  education: EducationRecord[];
  qualifications: QualificationRecord[];
  skills: SkillRecord[];
  documents: DocumentRecord[];
  performance: PerformanceRecord[];
  attendance: AttendanceSummary;
  leaves: LeaveRecord[];
  training: TrainingRecord[];
  promotions: PromotionRecord[];
  resignation?: ResignationDetails;
}

export const mockEmployees: FullEmployee[] = [];
