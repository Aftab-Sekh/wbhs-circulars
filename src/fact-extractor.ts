import {
  PrescriptionComparisonFacts,
  HospitalFact,
  CoveredItemFact,
  RateLimitFact,
  CircularItem,
  ManifestEntry
} from './types.js';

export class FactExtractor {
  // Known WBHS Healthcare Organisations (HCOs)
  private static KNOWN_HOSPITALS: { name: string; aliases: string[]; category?: string }[] = [
    { name: 'Tata Medical Center, Rajarhat', aliases: ['tata medical center', 'tmc rajarhat', 'tata medical'], category: 'Speciality Oncology' },
    { name: 'Neotia Getwel Healthcare Centre, Siliguri', aliases: ['neotia getwel', 'neotia healthcare', 'getwel'], category: 'Multispeciality' },
    { name: 'Paramount Hospital Pvt. Ltd., Siliguri', aliases: ['paramount hospital', 'paramount hospital pvt'], category: 'Multispeciality' },
    { name: 'Apollo Multispeciality Hospitals, Kolkata', aliases: ['apollo hospital', 'apollo multispeciality', 'apollo gleneagles'], category: 'Class-1 Multispeciality' },
    { name: 'Ruby General Hospital, Kolkata', aliases: ['ruby general hospital', 'ruby hospital'], category: 'Class-1 Multispeciality' },
    { name: 'Medica Superspecialty Hospital, Kolkata', aliases: ['medica superspecialty', 'medica hospital'], category: 'Class-1 Multispeciality' },
    { name: 'Fortis Hospital, Anandapur, Kolkata', aliases: ['fortis hospital', 'fortis anandapur'], category: 'Class-1 Multispeciality' },
    { name: 'B.M. Birla Heart Research Centre, Kolkata', aliases: ['b.m. birla', 'bm birla', 'birla heart'], category: 'Speciality Cardiac' },
    { name: 'Rabindranath Tagore International Institute of Cardiac Sciences (RTIICS), Kolkata', aliases: ['rtiics', 'rn tagore', 'rabindranath tagore'], category: 'Super-speciality' },
    { name: 'Peerless Hospitex Hospital & Research Centre, Kolkata', aliases: ['peerless hospitex', 'peerless hospital'], category: 'Multispeciality' },
    { name: 'Desun Hospital and Heart Institute, Kolkata', aliases: ['desun hospital', 'desun heart'], category: 'Class-1 Multispeciality' },
    { name: 'Woodlands Multispeciality Hospital, Kolkata', aliases: ['woodlands multispeciality', 'woodlands hospital'], category: 'Class-1 Multispeciality' },
    { name: 'Kothari Medical Centre, Kolkata', aliases: ['kothari medical centre', 'kothari medical'], category: 'Multispeciality' },
    { name: 'Belle Vue Clinic, Kolkata', aliases: ['belle vue clinic', 'belle vue'], category: 'Multispeciality' },
    { name: 'AMRI Hospitals (Dhakuria/Salt Lake/Mukundapur)', aliases: ['amri hospital', 'amri hospitals', 'amri dhakuria'], category: 'Multispeciality' },
    { name: 'Charnock Hospital, Kolkata', aliases: ['charnock hospital', 'charnock'], category: 'Multispeciality' },
    { name: 'ILS Hospitals (Salt Lake/Dumdum/Howrah)', aliases: ['ils hospital', 'ils hospitals'], category: 'Multispeciality' },
    { name: 'Narayana Superspeciality Hospital, Howrah', aliases: ['narayana superspeciality', 'narayana hospital howrah'], category: 'Super-speciality' },
    { name: 'Sankara Nethralaya, Kolkata', aliases: ['sankara nethralaya', 'sankara eye'], category: 'Speciality Eye' },
    { name: 'Susrut Eye Foundation & Research Centre', aliases: ['susrut eye', 'susrut'], category: 'Speciality Eye' },
    { name: 'Dristi Eye Hospital, Kolkata', aliases: ['dristi eye', 'dristi eye hospital'], category: 'Speciality Eye' },
    { name: 'Rotary Narayana Eye Hospital', aliases: ['rotary narayana', 'rotary eye'], category: 'Speciality Eye' },
    { name: 'Nightingale Hospital, Kolkata', aliases: ['nightingale hospital'], category: 'Class-1 Multispeciality' }
  ];

  // Recognizable Clinical Items, Drugs, Investigations & Procedures
  private static CLINICAL_TERMS: { term: string; displayName: string; type: CoveredItemFact['type'] }[] = [
    { term: 'surgical oncology', displayName: 'Surgical Oncology Procedures', type: 'Procedure' },
    { term: 'radiation oncology', displayName: 'Radiation Oncology (IMRT/IGRT/Brachytherapy)', type: 'Procedure' },
    { term: 'medical oncology', displayName: 'Medical Oncology (Chemotherapy / Immunotherapy)', type: 'Treatment' },
    { term: 'chemotherapy', displayName: 'Chemotherapy Daycare & Inpatient Infusion', type: 'Treatment' },
    { term: 'dialysis', displayName: 'Hemodialysis / Peritoneal Dialysis', type: 'Treatment' },
    { term: 'cardiology', displayName: 'Cardiology Services', type: 'Treatment' },
    { term: 'angioplasty', displayName: 'Coronary Angioplasty (PTCA with Stent)', type: 'Procedure' },
    { term: 'angiography', displayName: 'Coronary Angiography (CAG)', type: 'Investigation' },
    { term: 'bypass', displayName: 'Coronary Artery Bypass Graft (CABG)', type: 'Procedure' },
    { term: 'pacemaker', displayName: 'Pacemaker Implantation', type: 'Procedure' },
    { term: 'mri', displayName: 'MRI (Magnetic Resonance Imaging)', type: 'Investigation' },
    { term: 'ct scan', displayName: 'CT Scan / High Resolution CT (HRCT)', type: 'Investigation' },
    { term: 'pet scan', displayName: 'PET-CT Scan Whole Body', type: 'Investigation' },
    { term: 'ultrasonography', displayName: 'USG / Ultrasonography & Color Doppler', type: 'Investigation' },
    { term: 'endoscopy', displayName: 'Gastrointestinal Endoscopy / Colonoscopy', type: 'Investigation' },
    { term: 'cataract', displayName: 'Cataract Surgery (Phacoemulsification with Foldable IOL)', type: 'Procedure' },
    { term: 'knee replacement', displayName: 'Total Knee Replacement (TKR)', type: 'Procedure' },
    { term: 'hip replacement', displayName: 'Total Hip Replacement (THR)', type: 'Procedure' },
    { term: 'kidney transplant', displayName: 'Renal / Kidney Transplantation', type: 'Procedure' },
    { term: 'death claims', displayName: 'Death Claim Processing & Settlement', type: 'Package' },
    { term: 'cost of medicine', displayName: 'Cost of Medicine Reimbursement', type: 'Medicine' },
    { term: 'cancer medicine', displayName: 'Specialized Oncology & Cancer Chemotherapy Medicines', type: 'Medicine' },
    { term: 'reimbursement of cost of medicine', displayName: 'Outpatient / Inpatient Medicine Reimbursement', type: 'Medicine' },
    { term: 'pathology', displayName: 'Clinical Pathology & Biochemical Tests', type: 'Investigation' }
  ];

  /**
   * Extract purely structured comparison facts for prescription verification.
   * NO prose summaries, only tabular facts.
   */
  public static extractFacts(
    item: CircularItem | ManifestEntry,
    rawText: string
  ): PrescriptionComparisonFacts {
    const text = (rawText || '').trim();
    const sub = item.subject || '';
    const subLower = sub.toLowerCase();
    const textLower = text.toLowerCase();
    const cleanOneLine = text.replace(/\r\n/g, '\n').replace(/\n+/g, ' ').replace(/\s+/g, ' ');

    // 1. Memo Number & Circular Date
    const memoNo = item.memoNo;
    const circularDate = (item as any).dmyDate || (item as any).originalDate || '';
    const displayDate = item.displayDate || circularDate;

    // 2. Extract Effective / Expiry / Deadline Dates
    const effectiveDates: string[] = [];
    const dateMatchPatterns = [
      /(?:with effect from|w\.?e\.?f\.?|effective from)\s*([0-9]{1,2}(?:st|nd|rd|th)?[\s./-](?:January|February|March|April|May|June|July|August|September|October|November|December|[A-Za-z]{3}|[0-9]{1,2})[\s./-][0-9]{2,4})/gi,
      /(?:valid up to|valid till|validity extended (?:up to|till)|period up to)\s*([0-9]{1,2}(?:st|nd|rd|th)?[\s./-](?:January|February|March|April|May|June|July|August|September|October|November|December|[A-Za-z]{3}|[0-9]{1,2})[\s./-][0-9]{2,4})/gi,
      /(?:deadline for [^.]+? (?:up to|till))\s*([0-9]{1,2}(?:st|nd|rd|th)?[\s./-](?:January|February|March|April|May|June|July|August|September|October|November|December|[A-Za-z]{3}|[0-9]{1,2})[\s./-][0-9]{2,4})/gi,
      /(?:extended (?:the deadline|period) [^.]+? (?:up to|till))\s*([0-9]{1,2}(?:st|nd|rd|th)?[\s./-](?:January|February|March|April|May|June|July|August|September|October|November|December|[A-Za-z]{3}|[0-9]{1,2})[\s./-][0-9]{2,4})/gi
    ];

    for (const pat of dateMatchPatterns) {
      let m: RegExpExecArray | null;
      while ((m = pat.exec(cleanOneLine)) !== null) {
        const fullMatch = m[0].trim();
        if (!effectiveDates.includes(fullMatch)) {
          effectiveDates.push(fullMatch);
        }
      }
    }

    // Direct deadline mentions
    if (subLower.includes('extension of deadline') || subLower.includes('surrender')) {
      const deadlineM = cleanOneLine.match(/(?:extended (?:up to|till)|latest by)\s*([0-9]{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]+,?\s+[0-9]{4})/i);
      if (deadlineM && !effectiveDates.some(d => d.includes(deadlineM[1]))) {
        effectiveDates.push(`Deadline: ${deadlineM[0]}`);
      }
    }

    // 3. Hospital / HCO Names & Empanelment Status
    const hospitals: HospitalFact[] = [];
    const hospitalRegex = /([A-Z][A-Za-z\s.&,'-]{3,40}(?:Hospital|Healthcare Centre|Health Care Centre|Medical Center|Medical Centre|Clinic|Heart Research Centre|Institute of Cardiac Sciences|Nursing Home|Eye Hospital|Eye Foundation))/g;

    let hMatch: RegExpExecArray | null;
    const foundNames = new Set<string>();

    // Check against known hospital dictionary
    for (const kh of this.KNOWN_HOSPITALS) {
      if (subLower.includes(kh.aliases[0]) || kh.aliases.some(a => textLower.includes(a))) {
        let status: HospitalFact['status'] = 'Mentioned';
        if (textLower.includes('de-empanel') || subLower.includes('de-empanel') || textLower.includes('cancel')) {
          status = 'De-empaneled';
        } else if (textLower.includes('suspend') || subLower.includes('suspend')) {
          status = 'Suspended';
        } else if (textLower.includes('renew') || subLower.includes('renew') || textLower.includes('extension of empanelment') || subLower.includes('extension of empanelment')) {
          status = 'Renewed';
        } else if (textLower.includes('empanelled as') || subLower.includes('empanelment') || textLower.includes('fresh empanelment')) {
          status = 'Empaneled';
        }

        // Look for HCO code
        const codeMatch = cleanOneLine.match(new RegExp(`${kh.aliases[0]}[^.]*?(?:Code No\.?|Code:?)\\s*([0-9A-Z]+)`, 'i')) ||
                          cleanOneLine.match(/(?:Code No\.?|Code:?)\s*([0-9]{7,12})/i);

        hospitals.push({
          name: kh.name,
          status,
          code: codeMatch ? codeMatch[1] : undefined,
          category: kh.category
        });
        foundNames.add(kh.name.toLowerCase());
      }
    }

    // Also look for dynamic pattern matches if none matched
    if (hospitals.length === 0) {
      while ((hMatch = hospitalRegex.exec(cleanOneLine)) !== null) {
        const candidate = hMatch[1].trim();
        const candLower = candidate.toLowerCase();
        if (candLower.includes('government of') || candLower.includes('department') || foundNames.has(candLower)) {
          continue;
        }
        foundNames.add(candLower);

        let status: HospitalFact['status'] = 'Mentioned';
        if (textLower.includes('de-empanel') || subLower.includes('de-empanel')) status = 'De-empaneled';
        else if (textLower.includes('renew') || subLower.includes('renew') || subLower.includes('extension')) status = 'Renewed';
        else if (subLower.includes('empanelment')) status = 'Empaneled';

        hospitals.push({
          name: candidate,
          status
        });
        if (hospitals.length >= 3) break;
      }
    }

    // 4. Covered Medicines, Tests, Procedures & Packages
    const coveredItems: CoveredItemFact[] = [];
    const itemSet = new Set<string>();

    for (const term of this.CLINICAL_TERMS) {
      if (subLower.includes(term.term) || textLower.includes(term.term)) {
        if (!itemSet.has(term.displayName)) {
          itemSet.add(term.displayName);
          // Look for procedure or package code
          const codeMatch = cleanOneLine.match(new RegExp(`${term.term}[^.]*?(?:Code No\.?|Code:?)\\s*([0-9A-Z-]+)`, 'i'));
          coveredItems.push({
            name: term.displayName,
            type: term.type,
            code: codeMatch ? codeMatch[1] : undefined
          });
        }
      }
    }

    // If subject explicitly mentions rates or treatment
    if (subLower.includes('approved rates') && !itemSet.has('Approved WBHS Rate Schedule')) {
      coveredItems.push({
        name: 'Approved WBHS Package Rate Schedule',
        type: 'Package'
      });
    }

    // 5. Rates & Limits
    const ratesAndLimits: RateLimitFact[] = [];
    const ratePatterns = [
      /(?:Rs\.?|₹|INR)\s*([0-9,]+(?:\.[0-9]{2})?|-?)\s*(?:\/-\s*)?(?:per\s+[a-z]+|package|limit|ceiling|bed rent|day)?/gi,
      /(?:package rate|ceiling limit|maximum limit|revised rate|rate of)\s*(?:is\s*)?(?:Rs\.?|₹)?\s*([0-9,]+(?:\.[0-9]{2})?)/gi
    ];

    const foundRates = new Set<string>();
    for (const pat of ratePatterns) {
      let rm: RegExpExecArray | null;
      while ((rm = pat.exec(cleanOneLine)) !== null) {
        const val = rm[0].trim();
        if (!foundRates.has(val) && val.length < 35 && /\d/.test(val)) {
          foundRates.add(val);
          ratesAndLimits.push({
            item: sub.substring(0, 40),
            amountOrLimit: val
          });
          if (ratesAndLimits.length >= 5) break;
        }
      }
      if (ratesAndLimits.length >= 5) break;
    }

    // Rate reference notification fallback
    if (subLower.includes('rate') && ratesAndLimits.length === 0) {
      const refNotif = cleanOneLine.match(/(?:Notification No\.?\s*[0-9A-Z/()-]+(?:\s*dated\s*[0-9A-Za-z.,-]+)?)/i);
      ratesAndLimits.push({
        item: 'Rate Schedule Reference',
        amountOrLimit: refNotif ? refNotif[0] : 'Broadly aligned with Central Government Health Scheme (CGHS) rates'
      });
    }

    // 6. Key Conditions & Exclusions (Direct comparison facts, NO prose)
    const conditionsAndExclusions: string[] = [];

    // Cashless status
    if (subLower.includes('cashless') || textLower.includes('cashless')) {
      conditionsAndExclusions.push('Cashless Facility: Applicable for eligible beneficiaries holding valid WBHS enrollment');
    }

    // Card Surrender Condition (Crucial for active 2026 prescriptions!)
    if (subLower.includes('swastha sathi') || subLower.includes('ayushman') || textLower.includes('swasthya sathi') || textLower.includes('ayushman bharat')) {
      conditionsAndExclusions.push('Card Condition: Mandatory surrender of Swasthya Sathi and/or Ayushman Bharat cards with submission of proof/declaration');
    }

    // Pre-authorization / Prior Approval
    if (textLower.includes('prior approval') || textLower.includes('pre-authorization') || textLower.includes('permission')) {
      conditionsAndExclusions.push('Pre-authorization: Prior administrative approval / permission required before undergoing non-emergency procedure');
    }

    // Admission Scope (IPD / OPD)
    if (textLower.includes('indoor') || textLower.includes('ipd')) {
      conditionsAndExclusions.push('Scope: Indoor (IPD) hospitalisation treatment covered');
    }
    if (textLower.includes('opd') || textLower.includes('outpatient') || subLower.includes('medicine')) {
      conditionsAndExclusions.push('Scope: Outpatient (OPD) consultation & medicine reimbursement admissible as per schedule');
    }

    // Referral Requirement
    if (textLower.includes('referral') || textLower.includes('referred by')) {
      conditionsAndExclusions.push('Referral: Requires official referral from designated Govt hospital / medical officer');
    }

    // Non-admissible Items / Exclusions
    if (textLower.includes('non-admissible') || textLower.includes('excluded') || textLower.includes('not cover') || textLower.includes('dietary')) {
      conditionsAndExclusions.push('Exclusions: Non-medical consumables, luxury room charges, and dietary items strictly non-reimbursable');
    }

    // Submission Deadline / Timelines
    if (subLower.includes('death claim') || textLower.includes('death claim')) {
      conditionsAndExclusions.push('Claim Rule: Death claim must be accompanied by legal heir certificate, original bills, and prescribed Form-D');
    }

    // Default compliance rule if list is short
    if (conditionsAndExclusions.length === 0) {
      conditionsAndExclusions.push('Beneficiary Requirement: Production of valid WBHS enrollment ID and signed prescription by authorized medical specialist');
      conditionsAndExclusions.push('Reimbursement: Applicable only for treatments and procedures approved under WBHS schedule of charges');
    }

    return {
      id: item.id,
      memoNo,
      circularDate,
      displayDate,
      effectiveDates: effectiveDates.length > 0 ? effectiveDates : ['Refer to circular date / schedule'],
      hospitals: hospitals.length > 0 ? hospitals : [{ name: 'All Empaneled WBHS Health Care Organisations (Statewide)', status: 'Empaneled' }],
      coveredItems: coveredItems.length > 0 ? coveredItems : [{ name: sub.substring(0, 50), type: 'Package' }],
      ratesAndLimits: ratesAndLimits.length > 0 ? ratesAndLimits : [{ item: 'Standard Schedule of Charges', amountOrLimit: 'As per WBHS Schedule' }],
      conditionsAndExclusions
    };
  }
}
