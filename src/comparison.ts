import fs from 'fs';
import path from 'path';
import { CONFIG } from './config.js';
import { StorageService } from './storage.js';
import {
  ComparisonActionCategory,
  ComparisonFactsRecord,
  HcoDetailFact,
  MedicalScopeRulesFact,
  CircularItem,
  ManifestEntry
} from './types.js';

/**
 * Registry of known West Bengal Health Scheme (WBHS) Healthcare Organisations (HCOs).
 */
interface KnownHco {
  code?: string;
  name: string;
  aliases: string[];
  district: string;
  categorySpecialty: string;
}

const KNOWN_HCOS: KnownHco[] = [
  { code: '0411048', name: 'Tata Medical Center, Rajarhat', aliases: ['tata medical center', 'tmc rajarhat', 'tata medical centre', 'tata medical'], district: 'Kolkata / North 24 Parganas', categorySpecialty: 'Unispeciality Oncology' },
  { code: '0411001', name: 'Apollo Multispeciality Hospitals, Kolkata', aliases: ['apollo hospital', 'apollo gleneagles', 'apollo multispeciality'], district: 'Kolkata', categorySpecialty: 'Class-1 Multispeciality' },
  { code: '0411002', name: 'Ruby General Hospital, Kolkata', aliases: ['ruby general hospital', 'ruby hospital'], district: 'Kolkata', categorySpecialty: 'Class-1 Multispeciality' },
  { code: '0411042', name: 'Medica Superspecialty Hospital, Kolkata', aliases: ['medica superspecialty', 'medica hospital'], district: 'Kolkata', categorySpecialty: 'Class-1 Multispeciality' },
  { code: '0411040', name: 'Fortis Hospital, Anandapur, Kolkata', aliases: ['fortis hospital', 'fortis anandapur'], district: 'Kolkata', categorySpecialty: 'Class-1 Multispeciality' },
  { code: '0411004', name: 'B.M. Birla Heart Research Centre, Kolkata', aliases: ['b.m. birla', 'bm birla', 'birla heart'], district: 'Kolkata', categorySpecialty: 'Super-speciality Cardiac' },
  { code: '0411008', name: 'Rabindranath Tagore International Institute of Cardiac Sciences (RTIICS)', aliases: ['rtiics', 'rn tagore', 'rabindranath tagore'], district: 'Kolkata', categorySpecialty: 'Super-speciality Cardiac & Multispeciality' },
  { code: '0411005', name: 'Peerless Hospitex Hospital & Research Centre, Kolkata', aliases: ['peerless hospitex', 'peerless hospital'], district: 'Kolkata', categorySpecialty: 'Class-1 Multispeciality' },
  { code: '0411030', name: 'Desun Hospital and Heart Institute, Kolkata', aliases: ['desun hospital', 'desun heart'], district: 'Kolkata', categorySpecialty: 'Class-1 Multispeciality' },
  { code: '0411003', name: 'Woodlands Multispeciality Hospital, Kolkata', aliases: ['woodlands multispeciality', 'woodlands hospital'], district: 'Kolkata', categorySpecialty: 'Class-1 Multispeciality' },
  { code: '0411018', name: 'Kothari Medical Centre, Kolkata', aliases: ['kothari medical centre', 'kothari medical'], district: 'Kolkata', categorySpecialty: 'Class-1 Multispeciality' },
  { code: '0411007', name: 'Belle Vue Clinic, Kolkata', aliases: ['belle vue clinic', 'belle vue'], district: 'Kolkata', categorySpecialty: 'Class-1 Multispeciality' },
  { code: '0411009', name: 'AMRI Hospitals (Dhakuria/Salt Lake/Mukundapur)', aliases: ['amri hospital', 'amri hospitals', 'amri dhakuria'], district: 'Kolkata', categorySpecialty: 'Class-1 Multispeciality' },
  { code: '0411026', name: 'Charnock Hospital, Kolkata', aliases: ['charnock hospital', 'charnock'], district: 'Kolkata / North 24 Parganas', categorySpecialty: 'Multispeciality' },
  { code: '0411035', name: 'ILS Hospitals (Salt Lake/Dumdum/Howrah)', aliases: ['ils hospital', 'ils hospitals'], district: 'North 24 Parganas / Howrah', categorySpecialty: 'Multispeciality' },
  { code: '0411045', name: 'Narayana Superspeciality Hospital, Howrah', aliases: ['narayana superspeciality', 'narayana hospital howrah'], district: 'Howrah', categorySpecialty: 'Super-speciality' },
  { code: '0411019', name: 'Sankara Nethralaya, Kolkata', aliases: ['sankara nethralaya', 'sankara eye'], district: 'Kolkata', categorySpecialty: 'Speciality Eye' },
  { code: '0411025', name: 'Susrut Eye Foundation & Research Centre', aliases: ['susrut eye', 'susrut'], district: 'Kolkata / Salt Lake', categorySpecialty: 'Speciality Eye' },
  { code: '0411038', name: 'Dristi Eye Hospital, Kolkata', aliases: ['dristi eye', 'dristi eye hospital'], district: 'Kolkata', categorySpecialty: 'Speciality Eye' },
  { code: '0411039', name: 'Rotary Narayana Eye Hospital', aliases: ['rotary narayana', 'rotary eye'], district: 'Kolkata', categorySpecialty: 'Speciality Eye' },
  { code: '0411015', name: 'Nightingale Hospital, Kolkata', aliases: ['nightingale hospital'], district: 'Kolkata', categorySpecialty: 'Class-1 Multispeciality' },
  { code: '0422002', name: 'Neotia Getwel Healthcare Centre, Siliguri', aliases: ['neotia getwel', 'neotia healthcare', 'getwel'], district: 'Siliguri / Darjeeling', categorySpecialty: 'Multispeciality' },
  { code: '0422003', name: 'Paramount Hospital Pvt. Ltd., Siliguri', aliases: ['paramount hospital', 'paramount hospital pvt'], district: 'Siliguri / Darjeeling', categorySpecialty: 'Multispeciality' },
  { code: '0411022', name: 'Anandalok Hospital, Salt Lake', aliases: ['anandalok hospital', 'anandalok'], district: 'Kolkata / Salt Lake', categorySpecialty: 'Multispeciality' },
  { code: '0411033', name: 'Zenith Super Specialist Hospital, Belghoria', aliases: ['zenith super specialist', 'zenith hospital'], district: 'North 24 Parganas', categorySpecialty: 'Multispeciality' },
  { code: '0411010', name: 'Park Clinic, Kolkata', aliases: ['park clinic'], district: 'Kolkata', categorySpecialty: 'Multispeciality' }
];

/**
 * Recognized clinical procedures, investigations, medicines, treatments and packages.
 */
interface ClinicalTermDef {
  term: string;
  name: string;
  type: 'Medicine' | 'Investigation' | 'Procedure' | 'Package' | 'Treatment' | 'Other';
  codePattern?: RegExp;
}

const CLINICAL_TERMS: ClinicalTermDef[] = [
  { term: 'surgical oncology', name: 'Surgical Oncology Procedures', type: 'Procedure', codePattern: /surgical oncology[^0-9]*([0-9A-Z-]+)/i },
  { term: 'radiation oncology', name: 'Radiation Oncology (IMRT/IGRT/Brachytherapy)', type: 'Procedure' },
  { term: 'medical oncology', name: 'Medical Oncology (Chemotherapy / Immunotherapy)', type: 'Treatment' },
  { term: 'chemotherapy', name: 'Chemotherapy Daycare & Inpatient Infusion', type: 'Treatment' },
  { term: 'dialysis', name: 'Hemodialysis / Peritoneal Dialysis', type: 'Treatment' },
  { term: 'cardiology', name: 'Cardiology Services', type: 'Treatment' },
  { term: 'angioplasty', name: 'Coronary Angioplasty (PTCA with Stent)', type: 'Procedure' },
  { term: 'angiography', name: 'Coronary Angiography (CAG)', type: 'Investigation' },
  { term: 'bypass', name: 'Coronary Artery Bypass Graft (CABG)', type: 'Procedure' },
  { term: 'pacemaker', name: 'Pacemaker Implantation', type: 'Procedure' },
  { term: 'mri', name: 'MRI (Magnetic Resonance Imaging)', type: 'Investigation' },
  { term: 'ct scan', name: 'CT Scan / High Resolution CT (HRCT)', type: 'Investigation' },
  { term: 'pet scan', name: 'PET-CT Whole Body Scan', type: 'Investigation' },
  { term: 'ultrasonography', name: 'USG / Ultrasonography & Color Doppler', type: 'Investigation' },
  { term: 'endoscopy', name: 'Gastrointestinal Endoscopy / Colonoscopy', type: 'Investigation' },
  { term: 'cataract', name: 'Cataract Surgery (Phacoemulsification with Foldable IOL)', type: 'Procedure' },
  { term: 'knee replacement', name: 'Total Knee Replacement (TKR)', type: 'Procedure' },
  { term: 'hip replacement', name: 'Total Hip Replacement (THR)', type: 'Procedure' },
  { term: 'kidney transplant', name: 'Renal / Kidney Transplantation', type: 'Procedure' },
  { term: 'death claims', name: 'Death Claim Settlement Package', type: 'Package' },
  { term: 'cost of medicine', name: 'Cost of Medicine Reimbursement', type: 'Medicine' },
  { term: 'cancer medicine', name: 'Specialized Oncology & Cancer Chemotherapy Medicines', type: 'Medicine' },
  { term: 'reimbursement of cost of medicine', name: 'Outpatient / Inpatient Medicine Reimbursement', type: 'Medicine' },
  { term: 'pathology', name: 'Clinical Pathology & Biochemical Tests', type: 'Investigation' }
];

export class ComparisonExtractor {
  /**
   * Extract purely structured, non-summary comparison fields from a circular and its text.
   * Strictly NO prose summaries or long narrative paragraphs.
   */
  public static extract(
    item: CircularItem | ManifestEntry,
    rawText: string
  ): ComparisonFactsRecord {
    const text = (rawText || '').trim();
    const sub = item.subject || '';
    const subLower = sub.toLowerCase();
    const textLower = text.toLowerCase();
    const cleanOneLine = text.replace(/\r\n/g, '\n').replace(/\n+/g, ' ').replace(/\s+/g, ' ');

    // 1. Memo / Order No. & File / Reference No.
    const memoNo = item.memoNo;
    let fileNo: string | undefined = undefined;

    const fileNoPatterns = [
      /(?:File No\.?|e-File No\.?|e-Office File No\.?)\s*([0-9A-Z/()_-]+(?:\s*[0-9A-Z/()_-]+)*)/i,
      /(?:Ref\.?\s*No\.?|Reference No\.?)\s*([0-9A-Z/()_-]+)/i,
      /(?:U\.?O\.?\s*(?:No\.?)?)\s*([0-9A-Z/()_-]+)/i,
      /(?:No\.\s*)([0-9]{1,4}\/[0-9A-Za-z/()_-]+)/i
    ];
    for (const pat of fileNoPatterns) {
      const match = cleanOneLine.match(pat);
      if (match && match[1] && match[1].length > 4 && /\d/.test(match[1]) && !match[1].toLowerCase().includes('dated')) {
        fileNo = match[1].trim();
        break;
      }
    }

    // 2. Order Date, Effective / Start Date, and Validity / Expiry Date
    const orderDate = (item as any).dmyDate || (item as any).originalDate || item.displayDate || '';
    const displayDate = item.displayDate || orderDate;

    let effectiveStartDate: string | undefined = undefined;
    const effectiveMatch = cleanOneLine.match(/(?:with effect from|w\.?e\.?f\.?|effective from|from the date of issue)\s*([0-9]{1,2}(?:st|nd|rd|th)?[\s./-][A-Za-z0-9./-]+[\s./-][0-9]{2,4})/i) ||
                           cleanOneLine.match(/(?:with immediate effect)/i);
    if (effectiveMatch) {
      effectiveStartDate = effectiveMatch[0].trim();
    }

    let validityExpiryDate: string | undefined = undefined;
    const validityMatch = cleanOneLine.match(/(?:valid up to|valid till|validity extended (?:up to|till)|period up to|validity period of [^.]+? (?:up to|till)|tenure [^.]+? (?:up to|till)|extended [^.]+? (?:up to|till))\s*([0-9]{1,2}(?:st|nd|rd|th)?[\s./-][A-Za-z0-9./-]+[\s./-][0-9]{2,4})/i);
    if (validityMatch) {
      validityExpiryDate = validityMatch[0].trim();
    }

    // 3. Action / Category
    let actionCategory: ComparisonActionCategory = 'General Circular';

    if (
      subLower.includes('name change') ||
      subLower.includes('nomenclature') ||
      subLower.includes('formerly known as') ||
      subLower.includes('change of name') ||
      textLower.includes('change in nomenclature') ||
      textLower.includes('formerly known as')
    ) {
      actionCategory = 'Nomenclature/Name Change';
    } else if (
      subLower.includes('de-empanel') ||
      subLower.includes('suspension') ||
      subLower.includes('cancelled') ||
      textLower.includes('de-empanel') ||
      textLower.includes('suspended from empanelment')
    ) {
      actionCategory = 'De-empanelment/Suspension';
    } else if (
      subLower.includes('renewal') ||
      subLower.includes('extension of empanelment') ||
      subLower.includes('extension of validity') ||
      subLower.includes('validity extended') ||
      subLower.includes('period extended') ||
      subLower.includes('extension of deadline') ||
      subLower.includes('extend the deadline') ||
      subLower.includes('extended timeline') ||
      textLower.includes('renewal of empanelment')
    ) {
      actionCategory = 'Renewal/Extension';
    } else if (
      subLower.includes('empanelment') ||
      subLower.includes('fresh empanelment') ||
      subLower.includes('empanelled as') ||
      textLower.includes('pleased to empanel')
    ) {
      actionCategory = 'Empanelment';
    } else if (
      subLower.includes('rate') ||
      subLower.includes('package') ||
      subLower.includes('tariff') ||
      subLower.includes('ceiling') ||
      subLower.includes('surgical oncology') ||
      textLower.includes('approved rates for')
    ) {
      actionCategory = 'Rate/Package Revision';
    } else if (
      subLower.includes('medicine') ||
      subLower.includes('drug') ||
      subLower.includes('injectable') ||
      subLower.includes('pharmacy') ||
      subLower.includes('cost of medicine')
    ) {
      actionCategory = 'Drug/Medicine Rule';
    } else if (
      subLower.includes('claim') ||
      subLower.includes('reimbursement') ||
      subLower.includes('death claim') ||
      subLower.includes('prior approval') ||
      subLower.includes('form') ||
      subLower.includes('surrender') ||
      subLower.includes('surender') ||
      subLower.includes('swastha sathi') ||
      subLower.includes('ayushman')
    ) {
      actionCategory = 'Reimbursement/Claim Rule';
    }

    // 4. HCO / Hospital / Diagnostic Details
    const hcoDetails: HcoDetailFact[] = [];
    const matchedNames = new Set<string>();

    // Check known registry
    for (const kh of KNOWN_HCOS) {
      if (subLower.includes(kh.aliases[0]) || kh.aliases.some(a => textLower.includes(a))) {
        matchedNames.add(kh.name.toLowerCase());

        let status: HcoDetailFact['status'] = 'Mentioned';
        if (actionCategory === 'De-empanelment/Suspension') status = 'De-empaneled';
        else if (actionCategory === 'Renewal/Extension') status = 'Renewed';
        else if (actionCategory === 'Empanelment') status = 'Empaneled';
        else if (actionCategory === 'Nomenclature/Name Change') status = 'Name Changed';

        // Check for specific HCO code in text or use known code
        const codeMatch = cleanOneLine.match(new RegExp(`${kh.aliases[0]}[^.]*?(?:Code No\.?|Code:?)\\s*([0-9]{7,12})`, 'i')) ||
                          cleanOneLine.match(/(?:Code No\.?|Code:?)\s*([0-9]{7,12})/i);
        const hcoCode = codeMatch ? codeMatch[1] : kh.code;

        // Check for previous name if nomenclature change
        let previousName: string | undefined = undefined;
        if (actionCategory === 'Nomenclature/Name Change') {
          const prevMatch = cleanOneLine.match(/(?:formerly known as|earlier known as|earlier name|previous name)\s*([A-Za-z0-9\s.,&'-]+(?:Hospital|Centre|Center|Clinic|Institute))/i);
          if (prevMatch) previousName = prevMatch[1].trim();
        }

        hcoDetails.push({
          hcoCode,
          presentName: kh.name,
          previousName,
          addressDistrict: kh.district,
          categorySpecialty: kh.categorySpecialty,
          status
        });
      }
    }

    // Dynamic HCO extraction if none matched from registry
    if (hcoDetails.length === 0) {
      const hcoRegex = /([A-Z][A-Za-z\s.&,'-]{3,45}(?:Hospital|Healthcare Centre|Health Care Centre|Medical Center|Medical Centre|Clinic|Heart Research Centre|Institute of Cardiac Sciences|Nursing Home|Eye Hospital|Eye Foundation|Diagnostic Centre))/g;
      let dynMatch: RegExpExecArray | null;
      while ((dynMatch = hcoRegex.exec(cleanOneLine)) !== null) {
        const cand = dynMatch[1].trim();
        const candLower = cand.toLowerCase();
        if (candLower.includes('government of') || candLower.includes('finance department') || candLower.includes('health scheme') || matchedNames.has(candLower)) {
          continue;
        }
        matchedNames.add(candLower);

        const codeMatch = cleanOneLine.match(/(?:Code No\.?|Code:?)\s*([0-9]{7,12})/i);

        let status: HcoDetailFact['status'] = 'Mentioned';
        if (actionCategory === 'De-empanelment/Suspension') status = 'De-empaneled';
        else if (actionCategory === 'Renewal/Extension') status = 'Renewed';
        else if (actionCategory === 'Empanelment') status = 'Empaneled';
        else if (actionCategory === 'Nomenclature/Name Change') status = 'Name Changed';

        hcoDetails.push({
          hcoCode: codeMatch ? codeMatch[1] : undefined,
          presentName: cand,
          status,
          categorySpecialty: 'Health Care Organisation (HCO)'
        });
        if (hcoDetails.length >= 3) break;
      }
    }

    // If still empty, provide general statewide HCO classification
    if (hcoDetails.length === 0) {
      hcoDetails.push({
        presentName: 'All Empaneled WBHS Health Care Organisations (Statewide)',
        status: actionCategory === 'Empanelment' ? 'Empaneled' : (actionCategory === 'Renewal/Extension' ? 'Renewed' : 'Unchanged'),
        categorySpecialty: 'Statewide Empaneled HCOs',
        addressDistrict: 'West Bengal'
      });
    }

    // 5. Medical Scope & Rules: Covered treatments, excluded items, rates/caps, deadlines, prior orders
    const coveredTreatments: MedicalScopeRulesFact['coveredTreatments'] = [];
    const itemSet = new Set<string>();

    for (const def of CLINICAL_TERMS) {
      if (subLower.includes(def.term) || textLower.includes(def.term)) {
        if (!itemSet.has(def.name)) {
          itemSet.add(def.name);
          let code: string | undefined = undefined;
          if (def.codePattern) {
            const cm = cleanOneLine.match(def.codePattern);
            if (cm) code = cm[1];
          }
          coveredTreatments.push({
            name: def.name,
            type: def.type,
            code
          });
        }
      }
    }

    if (coveredTreatments.length === 0) {
      coveredTreatments.push({
        name: sub.substring(0, 60),
        type: actionCategory === 'Rate/Package Revision' ? 'Package' : 'Other'
      });
    }

    // Excluded treatments
    const excludedTreatments: string[] = [];
    if (textLower.includes('non-admissible') || textLower.includes('excluded') || textLower.includes('not reimbursable') || textLower.includes('dietary')) {
      excludedTreatments.push('Non-medical consumables, luxury room rent, and dietary charges strictly non-reimbursable');
    }
    if (textLower.includes('without prior approval') || textLower.includes('unauthorized')) {
      excludedTreatments.push('Non-emergency treatment in unapproved HCO without prior administrative approval excluded');
    }

    // Rates & Caps
    const ratesAndCaps: MedicalScopeRulesFact['ratesAndCaps'] = [];
    const rateMatches = cleanOneLine.match(/(?:Rs\.?|₹|INR)\s*([0-9,]+(?:\.[0-9]{2})?|-?)\s*(?:\/-\s*)?(?:per\s+[a-z]+|package|limit|ceiling|bed rent|day)?/gi);
    if (rateMatches) {
      const foundRates = new Set<string>();
      for (const rm of rateMatches) {
        const val = rm.trim();
        if (/\d/.test(val) && !foundRates.has(val) && val.length < 35) {
          foundRates.add(val);
          ratesAndCaps.push({
            item: sub.substring(0, 40),
            amountOrLimit: val
          });
          if (ratesAndCaps.length >= 6) break;
        }
      }
    }

    if (ratesAndCaps.length === 0 && actionCategory === 'Rate/Package Revision') {
      ratesAndCaps.push({
        item: 'Standard WBHS Package Tariff',
        amountOrLimit: 'As per approved WBHS Schedule of Charges'
      });
    }

    // Deadlines
    const deadlines: string[] = [];
    if (subLower.includes('deadline') || textLower.includes('deadline') || subLower.includes('surrender') || subLower.includes('surender')) {
      const deadlinePatterns = [
        /(?:stipulated therein up to|deadline for [^.]+? (?:up to|till)|extended [^.]+? (?:up to|till)|latest by)\s*([0-9]{1,2}(?:st|nd|rd|th)?[\s./-][A-Za-z0-9./-]+(?:,?\s*[0-9]{4})?)/gi,
        /(?:deadline [^.]+? (?:up to|till)|up to\s+[0-9]{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]+,?\s+[0-9]{4})/gi
      ];
      for (const pat of deadlinePatterns) {
        let dm: RegExpExecArray | null;
        while ((dm = pat.exec(cleanOneLine)) !== null) {
          const val = dm[0].trim();
          if (!deadlines.includes(val) && deadlines.length < 3) deadlines.push(val);
        }
      }
      if (deadlines.length === 0 && validityExpiryDate) deadlines.push(validityExpiryDate);
    }

    // Prior / Referenced Orders
    const priorOrders: string[] = [];
    const priorMatches = cleanOneLine.match(/(?:Notification No\.?|Order No\.?|Memo No\.?)\s*([0-9A-Z/()_-]+(?:\s*dated\s*[0-9A-Za-z.,-]+)?)/gi);
    if (priorMatches) {
      const foundPrior = new Set<string>();
      for (const pm of priorMatches) {
        const p = pm.trim();
        if (!foundPrior.has(p) && !p.includes(memoNo) && p.length < 50) {
          foundPrior.add(p);
          priorOrders.push(p);
          if (priorOrders.length >= 4) break;
        }
      }
    }

    // Conditions
    const conditions: string[] = [];
    if (subLower.includes('cashless') || textLower.includes('cashless')) {
      conditions.push('Cashless Facility: Admissible for enrolled employees & pensioners at empaneled HCOs');
    }
    if (subLower.includes('swastha sathi') || subLower.includes('ayushman') || textLower.includes('swasthya sathi') || textLower.includes('ayushman bharat')) {
      conditions.push('Card Condition: Mandatory surrender of Swasthya Sathi / Ayushman Bharat card with proof submission');
    }
    if (textLower.includes('prior approval') || textLower.includes('pre-authorization')) {
      conditions.push('Pre-authorization: Prior administrative approval required before undergoing non-emergency procedure');
    }
    if (textLower.includes('indoor') || textLower.includes('ipd')) {
      conditions.push('Scope: Indoor (IPD) hospitalisation treatment covered');
    }
    if (textLower.includes('opd') || textLower.includes('outpatient') || subLower.includes('medicine')) {
      conditions.push('Scope: Outpatient (OPD) consultation & medicine reimbursement admissible as per schedule');
    }
    if (conditions.length === 0) {
      conditions.push('Production of valid WBHS enrollment ID and doctor prescription required');
    }

    // Status & Flags
    const isScanned = (item as any).isScanned || text.length < CONFIG.SCANNED_MIN_CHARS;
    const needsOcr = isScanned && text.length < 50;

    return {
      id: item.id,
      memoNo,
      fileNo,
      orderDate,
      displayDate,
      effectiveStartDate,
      validityExpiryDate,
      actionCategory,
      hcoDetails,
      medicalScope: {
        coveredTreatments,
        excludedTreatments,
        ratesAndCaps,
        deadlines,
        priorOrders,
        conditions
      },
      isScanned,
      needsOcr,
      rawTextPreview: text.length > 0 ? text.substring(0, 180).replace(/\s+/g, ' ') : undefined,
      extractedAt: new Date().toISOString()
    };
  }
}

/**
 * Backfill comparison facts for all circulars in the archive.
 * Reads manifest and extracted texts, extracts structured facts, and writes data/comparison_facts.json.
 */
export async function backfillAllComparisonFacts(): Promise<ComparisonFactsRecord[]> {
  console.log(`\n============================================================`);
  console.log(`[ComparisonFacts] Starting extraction across all archive circulars...`);
  console.log(`============================================================`);

  const storage = new StorageService();
  const manifestMap = storage.loadManifest(true);
  const extractedMap = storage.loadExtractedTexts(true);

  const circulars = storage.getAllCircularsSorted();
  console.log(`[ComparisonFacts] Total circulars to process: ${circulars.length}`);

  const factsList: ComparisonFactsRecord[] = [];
  let scannedCount = 0;
  let hcoCount = 0;
  let rateCount = 0;

  for (let i = 0; i < circulars.length; i++) {
    const item = circulars[i];
    const textRecord = extractedMap.get(item.id);
    const rawText = textRecord?.text || '';

    const facts = ComparisonExtractor.extract(item, rawText);
    factsList.push(facts);
    storage.setComparisonFacts(facts);

    if (facts.isScanned) scannedCount++;
    if (facts.hcoDetails.length > 0 && facts.hcoDetails[0].status !== 'Unchanged') hcoCount++;
    if (facts.medicalScope.ratesAndCaps.length > 0) rateCount++;

    if ((i + 1) % 50 === 0 || i + 1 === circulars.length) {
      console.log(`  Processed ${i + 1}/${circulars.length} circulars...`);
    }
  }

  storage.saveComparisonFacts();

  console.log(`\n============================================================`);
  console.log(`[ComparisonFacts] Extraction Completed Successfully!`);
  console.log(`  Total Circulars Processed:  ${factsList.length}`);
  console.log(`  HCO Empanelment Records:    ${hcoCount}`);
  console.log(`  Rate & Package Records:     ${rateCount}`);
  console.log(`  Scanned / Image Documents:  ${scannedCount}`);
  console.log(`  Output Database:            ${CONFIG.COMPARISON_FACTS_FILE}`);
  console.log(`============================================================\n`);

  return factsList;
}

// If invoked directly from CLI
if (process.argv[1] && (process.argv[1].endsWith('comparison.ts') || process.argv[1].endsWith('comparison.js'))) {
  backfillAllComparisonFacts().catch(err => {
    console.error('[ComparisonFacts Error]', err);
    process.exit(1);
  });
}
