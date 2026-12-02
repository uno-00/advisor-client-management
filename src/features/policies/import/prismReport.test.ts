import { describe, expect, it } from 'vitest';
import { contractStatus, dashDate, fundName, longDate, moneyCents, parseName, parsePolicyReport, paymentMethod, relationship, usDate } from './prismReport';
import { allocationPlan, blockingIssues, initialEdits, toImportInput, toTitle } from './importInput';
import { stripSeparator } from './ocr';

// Made-up report text shaped like the OCR output of a Policy Information Report, including the OCR's usual mistakes:
// the ":" read as i/f/#/1/¥, "INFORCE" without a space, and a unit price that lost its decimal point ("336").
const SAMPLE = `
POLICY INFORMATION REPORT
POLICY NUMBER : 99990001
POLICY OWNER                i SANTOS, MARIA REYES                           CONTRACT STATUS         i INFORCE
INSURED NAME                i SANTOS, MARIA REYES                           PLAN DESCRIPTION          f PRULINK ASSURANCE ACCOUNT PLUS
AGENT NAME                  f DELA CRUZ, ANA LYN MARIE        BRANCH NAME               # SAMPLE BRANCH LIA INC.
POLICY EFFECTIVE DATE ® 03/21/2020                                    PLAN CURRENCY            i PHP
FIRST ISSUE DATE             I 03/21/2020                                      PREMIUM STATUS           i PREMIUM PAYING
NON-FORFEITURE STATUS : N/A                                               SUM ASSURED               + 2,500,000.00
DIVIDENT OPTION             N/A                                                  NET CASH VALUE            : 0.00
ACCUMULATED DIVIDEND : 0.00
MAILING ADDRESS             ¥ SAMPLE RD BARANGAY UNO SAMPLE PROVINCE
RESIDENCE ADDRESS          i SAMPLE RD BARANGAY UNO SAMPLE PROVINCE
PAYMENT METHOD         : TOKEN PAYMENT                              BILLING FREQUENCY       f MONTHLY
PAID TO DATE                1 10/21/2026                                       MODAL PREMIUM           : 3,000.00
SINGLE PREMIUM        : 0.00
rE     | 2     2
PLAN/RIDER                               DESCRIPTION                                  SUM ASSURED        CONTRACT STATUS      PREMIUM STATUS
PLPP                        PRULINK ASSURANCE ACCOUNT PLUS                                    2,500,000.00             IN FORCE               PREMIUM PAYING
PPTD                     Total & Permanent Disability                                                1,000,000.00            IN FORCE             PREMIUM PAYING
PPWT                     Waiver of Premium on TPD                                                        3,000.00            IN FORCE              PREMIUM PAYING
A     CIEE
FUND TYPE                               UNIT BALANCE             UNIT PRICE               PRICE DATE              FUND VALUE
Sample Equity Fund                                              10,000.00                   1.57        11/26/2026                  15,700.00
Sample Managed Fund                                            5,000.00                   336        11/26/2026                  16,800.00
SIRE SE pF
NAME                             RELATIONSHIP           BIRTH DATE           PERCENTAGE           DESIGNATION
SANTOS, ANA REYES                                     SISTER                    20-OCT-1998                       60.00%             P-RE
SANTOS, PEDRO                                         FATHER                    04-JAN-1959                       40.00%             P-IR
SANTOS, LITO REYES                                    BROTHER                   21-JAN-1985                      100.00%             S-RE
BENEFICIARY DESIGNATION LEGEND: ~~ P-Primary ~ S-Secondary =~ RE-Revocable  IR-Irrevocable
Displayed data are as of November 27, 2026
Note: The Disclaimer and Copyright provisions can be viewed in the PRISM About page.
`;

describe('small readers', () => {
  it('reads dates, money and names', () => {
    expect(usDate('I 03/21/2020')).toBe('2020-03-21');
    expect(usDate('13/40/2020')).toBeUndefined();
    expect(dashDate('04-JAN-1959')).toBe('1959-01-04');
    expect(longDate('November 27, 2026')).toBe('2026-11-27');
    expect(moneyCents('+ 2,500,000.00')).toBe(250_000_000);
    expect(moneyCents('336')).toBeUndefined(); // no decimals → not trusted
    expect(parseName('SANTOS, MARIA REYES')).toMatchObject({ firstName: 'Maria', middleName: 'Reyes', lastName: 'Santos', fullName: 'Maria Reyes Santos' });
    expect(parseName('DELA CRUZ, ANA LYN MARIE')).toMatchObject({ firstName: 'Ana Lyn', middleName: 'Marie', lastName: 'Dela Cruz' });
    expect(parseName('SANTOS, PEDRO')).toMatchObject({ firstName: 'Pedro', middleName: undefined, lastName: 'Santos' });
    expect(contractStatus('INFORCE')).toBe('in_force');
    expect(contractStatus('LAPSED')).toBe('lapsed');
    expect(paymentMethod('TOKEN PAYMENT')).toBe('token_payment');
    expect(paymentMethod('ADA')).toBe('auto_debit');
    expect(relationship('MOTHER')).toBe('parent');
    expect(relationship('NEPHEW')).toBe('other');
    expect(toTitle('SAMPLE BRANCH LIA INC.')).toBe('Sample Branch LIA Inc.');
    expect(toTitle('PRULINK ASSURANCE ACCOUNT PLUS')).toBe('PRULink Assurance Account Plus');
    expect(fundName('PRUIlink Equity Fund')).toBe('PRULink Equity Fund');
    expect(fundName('PRUlink Global MarketNavigator')).toBe('PRULink Global MarketNavigator');
    expect(fundName('PRU1ink  Managed Fund')).toBe('PRULink Managed Fund');
  });
});

describe('parsePolicyReport', () => {
  const r = parsePolicyReport(SAMPLE);

  it('reads the general and payment information', () => {
    expect(r).toMatchObject({
      policyNumber: '99990001',
      contractStatus: 'in_force',
      productName: 'PRULINK ASSURANCE ACCOUNT PLUS',
      productType: 'investment_linked',
      planCode: 'PLPP',
      branchName: 'SAMPLE BRANCH LIA INC.',
      effectiveDate: '2020-03-21',
      firstIssueDate: '2020-03-21',
      currency: 'PHP',
      premiumStatus: 'premium_paying',
      sumAssuredCents: 250_000_000,
      nonForfeitureStatus: 'N/A',
      dividendOption: 'N/A',
      accumulatedDividendCents: 0,
      netCashValueCents: 0,
      residenceAddress: 'SAMPLE RD BARANGAY UNO SAMPLE PROVINCE',
      paymentMethod: 'token_payment',
      mode: 'monthly',
      paidToDate: '2026-10-21',
      modalPremiumCents: 300_000,
      singlePremiumCents: 0,
      valuesAsOf: '2026-11-27',
    });
    expect(r.owner?.fullName).toBe('Maria Reyes Santos');
    expect(r.insured?.raw).toBe(r.owner?.raw);
  });

  it('separates the base plan from the riders', () => {
    expect(r.riders.map((x) => [x.code, x.description, x.sumAssuredCents, x.contractStatus])).toEqual([
      ['PPTD', 'Total & Permanent Disability', 100_000_000, 'in_force'],
      ['PPWT', 'Waiver of Premium on TPD', 300_000, 'in_force'],
    ]);
  });

  it('reads funds and corrects a unit price that lost its decimal point, with a warning', () => {
    expect(r.funds).toEqual([
      { fundName: 'Sample Equity Fund', unitBalance: 10000, unitPrice: 1.57, priceDate: '2026-11-26', fundValueCents: 1_570_000 },
      { fundName: 'Sample Managed Fund', unitBalance: 5000, unitPrice: 3.36, priceDate: '2026-11-26', fundValueCents: 1_680_000 },
    ]);
    expect(r.warnings.some((w) => w.includes('Sample Managed Fund') && w.includes('3.36'))).toBe(true);
  });

  it('reads beneficiaries with designation and revocability', () => {
    expect(r.beneficiaries.map((b) => [b.name.fullName, b.relationship, b.birthDate, b.percent, b.designation, b.irrevocable])).toEqual([
      ['Ana Reyes Santos', 'sibling', '1998-10-20', 60, 'primary', false],
      ['Pedro Santos', 'parent', '1959-01-04', 40, 'primary', true],
      ['Lito Reyes Santos', 'sibling', '1985-01-21', 100, 'secondary', false],
    ]);
  });

  // Secondary · Revocable ("S-RE") is kept even when OCR garbles the code.
  it('reads the designation code through common OCR misreads', () => {
    const table = (rows: string[]) => parsePolicyReport(['NAME                             RELATIONSHIP           BIRTH DATE           PERCENTAGE           DESIGNATION', ...rows].join('\n')).beneficiaries;
    const row = (code: string, pct = '100.00%') => `SANTOS, LITO REYES                     BROTHER                21-JAN-1985              ${pct}             ${code}`;
    for (const code of ['S-RE', '5-RE', '$-RE', '8-RE', 'S - RE', 'S-R E', 'SRE', 'S-RF', 's-re', '§-RE']) {
      expect(table([row(code)]).map((b) => [b.designation, b.irrevocable, b.designationGuessed])).toEqual([['secondary', false, undefined]]);
    }
    for (const code of ['S-IR', '5-1R', 'S-lR', 'S-|R']) expect(table([row(code)])[0]).toMatchObject({ designation: 'secondary', irrevocable: true });
    for (const code of ['P-RE', 'F-RE']) expect(table([row(code)])[0]).toMatchObject({ designation: 'primary', irrevocable: false });
    expect(table([row('SECONDARY REVOCABLE')])[0]).toMatchObject({ designation: 'secondary', irrevocable: false });
    expect(table([row('S-RE', '100.00%S-RE').replace(/\s+S-RE$/, '')])[0]).toMatchObject({ designation: 'secondary', percent: 100 }); // no gap after the %
  });

  it('keeps a beneficiary whose code is unreadable, working out secondary from the shares, with a warning', () => {
    const text = [
      'NAME                             RELATIONSHIP           BIRTH DATE           PERCENTAGE           DESIGNATION',
      'SANTOS, ANA REYES                SISTER                 20-OCT-1998          100.00%              P-RE',
      'SANTOS, LITO REYES               BROTHER                21-JAN-1985          100.00%              ~~',
      'BENEFICIARY DESIGNATION LEGEND: ~~ P-Primary ~ S-Secondary =~ RE-Revocable  IR-Irrevocable',
    ].join('\n');
    const rep = parsePolicyReport(text);
    expect(rep.beneficiaries.map((b) => [b.name.fullName, b.designation, b.irrevocable, !!b.designationGuessed])).toEqual([
      ['Ana Reyes Santos', 'primary', false, false],
      ['Lito Reyes Santos', 'secondary', false, true],
    ]);
    expect(rep.warnings.some((w) => w.includes('Lito Reyes Santos') && w.includes('Secondary · Revocable'))).toBe(true);
  });

  it('reports what it could not read', () => {
    const partial = parsePolicyReport('POLICY NUMBER : 12345678\nPOLICY OWNER : SANTOS, MARIA');
    expect(partial.warnings).toEqual(expect.arrayContaining([expect.stringMatching(/modal premium/), expect.stringMatching(/first issue date/)]));
  });
});

describe('line-by-line re-reads', () => {
  it('win over the page text for the free-text fields', () => {
    const r = parsePolicyReport(SAMPLE.replace('¥ SAMPLE RD BARANGAY UNO SAMPLE PROVINCE', '¥ B4112 SAMPLE RD'), {
      'MAILING ADDRESS': 'B4 L12 SAMPLE RD',
      'PLAN DESCRIPTION': 'PRULINK ELITE PROTECTOR 10',
    });
    expect(r.mailingAddress).toBe('B4 L12 SAMPLE RD');
    expect(r.productName).toBe('PRULINK ELITE PROTECTOR 10');
    expect(r.residenceAddress).toBe('SAMPLE RD BARANGAY UNO SAMPLE PROVINCE'); // no re-read: page text
  });

  it('drops the misread ":" separator but keeps real leading digits', () => {
    expect(stripSeparator('+ B4 L12 SAMPAGUITA VILLAGE')).toBe('B4 L12 SAMPAGUITA VILLAGE');
    expect(stripSeparator("' REYES, MARIA")).toBe('REYES, MARIA');
    expect(stripSeparator('i NATIONAL RD')).toBe('NATIONAL RD');
    expect(stripSeparator('1234 MABINI ST')).toBe('1234 MABINI ST');
  });
});

describe('allocation schedule from the plan description', () => {
  it('recognizes PAA Plus and the Elite Series, whatever the exact wording', () => {
    expect(allocationPlan('PRULINK ASSURANCE ACCOUNT PLUS').plan).toBe('PRULink Assurance Account Plus');
    expect(allocationPlan('PAA PLUS').plan).toBe('PRULink Assurance Account Plus');
    expect(allocationPlan('PRULINK ELITE PROTECTOR 10').plan).toBe('PRULink Elite 10');
    expect(allocationPlan('PRULink Elite Protector Series 15').plan).toBe('PRULink Elite 15');
    expect(allocationPlan('PRULINK ELITE 5').plan).toBe('PRULink Elite 5');
    expect(allocationPlan('PRULINK ELITE 50').recognized).toBe(false);
    expect(allocationPlan('PRULINK ELITE')).toEqual({ plan: null, recognized: false, eliteWithoutTerm: true });
    expect(allocationPlan('PRULink Assurance Account').recognized).toBe(false);
  });
});

describe('import payload', () => {
  const r = parsePolicyReport(SAMPLE);

  it('prefills the preview and builds the import payload', () => {
    const e = initialEdits(r);
    expect(e).toMatchObject({ policyNumber: '99990001', productName: 'PRULink Assurance Account Plus', status: 'in_force', issueDate: '2020-03-21', modalPremium: '3000.00', mode: 'monthly', paymentMethod: 'token_payment', clientId: '' });
    expect(e.client).toMatchObject({ firstName: 'Maria', middleName: 'Reyes', lastName: 'Santos', address: 'Sample Rd Barangay Uno Sample Province' });
    expect(blockingIssues(e)).toEqual([]);
    expect(e.delivery).toBe('delivered'); // issued in 2020: delivered long ago
    expect(initialEdits({ ...r, firstIssueDate: undefined, effectiveDate: undefined }).delivery).toBe('for_delivery');

    const input = toImportInput(r, e);
    expect(input.clientId).toBeUndefined();
    expect(input.delivery).toBe('delivered');
    expect(input.client).toMatchObject({ firstName: 'Maria', lastName: 'Santos' });
    expect(input.policy).toMatchObject({ policyNumber: '99990001', premiumCents: 300_000, status: 'in_force', paidToDate: '2026-10-21', planCode: 'PLPP', branchName: 'Sample Branch LIA Inc.' });
    expect(input.policy.insured).toEqual({ name: 'Maria Reyes Santos', relationship: 'self' });
    expect(input.policy.riders).toHaveLength(2);
    expect(input.policy.funds).toHaveLength(2);
    expect(input.policy.beneficiaries).toHaveLength(3);
  });

  it('the advisor can correct primary/secondary and revocable/irrevocable in the preview, and that is what is saved', () => {
    const e = initialEdits(r);
    expect(e.beneficiaryDesignations).toEqual(['primary', 'primary', 'secondary']);
    expect(e.beneficiaryIrrevocable).toEqual([false, true, false]);
    const input = toImportInput(r, { ...e, beneficiaryIrrevocable: [false, true, true] });
    expect(input.policy.beneficiaries[2]).toMatchObject({ name: 'Lito Reyes Santos', designation: 'secondary', irrevocable: true, percent: 100 });
    // Marking the secondary as primary makes the primary shares 200%: saving is blocked until fixed.
    expect(blockingIssues({ ...e, beneficiaryDesignations: ['primary', 'primary', 'primary'] }, r)).toEqual([expect.stringMatching(/total 200%/)]);
    expect(blockingIssues({ ...e, beneficiaryDesignations: ['secondary', 'secondary', 'secondary'] }, r)).toContain('Secondary beneficiaries need at least one primary beneficiary.');
  });

  it('attaches to an existing client and blocks saving when required fields are missing', () => {
    const e = { ...initialEdits(r, 'c_42'), modalPremium: '', status: '' as const };
    expect(blockingIssues(e)).toEqual(expect.arrayContaining([expect.stringMatching(/modal premium/), expect.stringMatching(/contract status/)]));
    expect(toImportInput(r, { ...e, modalPremium: '3000', status: 'in_force' }).clientId).toBe('c_42');
  });
});
