/* Seed data for the demo. Idempotent — only writes if store is empty. */
window.MockData = {
  seed() {
    if (localStorage.getItem('bmg_store')) return;
    localStorage.setItem('bmg_store', JSON.stringify(this.getData()));
  },

  getData() {
    const now = Date.now();
    const past3d = new Date(now - 3 * 24 * 3600 * 1000).toISOString();

    return {
      seeded: true,

      users: {
        C001:   { id: 'C001',   name: 'Rahul Sharma', phone: '9876543210', email: 'rahul@example.com',      role: 'CUSTOMER' },
        A001:   { id: 'A001',   name: 'Vikram Singh', phone: '9876543211', email: 'vikram@securex.in',     role: 'AGENCY_OWNER', agencyId: 'AG001' },
        A002:   { id: 'A002',   name: 'Priya Nair',   phone: '9876543212', email: 'priya@guardforce.in',   role: 'AGENCY_OWNER', agencyId: 'AG002' },
        G001:   { id: 'G001',   name: 'Suresh Kumar', phone: '9876543213', email: 'suresh@example.com',    role: 'GUARD', agencyId: 'AG001' },
        G002:   { id: 'G002',   name: 'Manoj Reddy',  phone: '9876543214', email: 'manoj@example.com',     role: 'GUARD', agencyId: 'AG001' },
        G003:   { id: 'G003',   name: 'Anil Verma',   phone: '9876543215', email: 'anil@example.com',      role: 'GUARD', agencyId: 'AG002' },
        ADM001: { id: 'ADM001', name: 'Prerana P.',   phone: '9876543216', email: 'admin@bookmyguard.in',  role: 'ADMIN' },
      },

      categories: [
        { id: 'cat_event',       name: 'Event Security',       icon: '🎪' },
        { id: 'cat_personal',    name: 'Personal Security',    icon: '👤' },
        { id: 'cat_travel',      name: 'Travel Security',      icon: '🚗' },
        { id: 'cat_corporate',   name: 'Corporate Security',   icon: '🏢' },
        { id: 'cat_residential', name: 'Residential Security', icon: '🏠' },
        { id: 'cat_commercial',  name: 'Commercial Security',  icon: '🏬' },
      ],

      areas: [
        { id: 'area_blr_c', name: 'Bengaluru Central', pincodes: ['560001'] },
        { id: 'area_blr_n', name: 'Bengaluru North',   pincodes: ['560045'] },
        { id: 'area_blr_s', name: 'Bengaluru South',   pincodes: ['560004'] },
        { id: 'area_mys',   name: 'Mysuru',            pincodes: ['570001'] },
      ],

      agencies: {
        AG001: {
          id: 'AG001', ownerUserId: 'A001',
          legalName: 'SecureX Services Pvt Ltd', brandName: 'SecureX',
          repName: 'Vikram Singh',
          contactEmail: 'vikram@securex.in', contactPhone: '9876543211',
          categories: ['cat_event', 'cat_corporate', 'cat_residential'],
          areas: ['area_blr_c', 'area_blr_n'],
          status: 'APPROVED',
          psara: {
            number: 'KA/PSARA/2024/1234',
            entity: 'SecureX Services Pvt Ltd',
            authority: 'Karnataka State Security Board',
            territory: 'Bengaluru',
            validFrom: '2024-01-01', validTo: '2027-12-31',
            status: 'APPROVED',
          },
          pricing: { baseHourly: 500, minDurationHrs: 4, overtimeRate: 750 },
          rating: 4.5, jobsCompleted: 128,
          submittedAt: past3d, approvedAt: past3d,
        },
        AG002: {
          id: 'AG002', ownerUserId: 'A002',
          legalName: 'GuardForce Security', brandName: 'GuardForce',
          repName: 'Priya Nair',
          contactEmail: 'priya@guardforce.in', contactPhone: '9876543212',
          categories: ['cat_event', 'cat_personal', 'cat_travel'],
          areas: ['area_blr_c', 'area_blr_s', 'area_mys'],
          status: 'UNDER_REVIEW',
          psara: {
            number: 'KA/PSARA/2024/5678',
            entity: 'GuardForce Security',
            authority: 'Karnataka State Security Board',
            territory: 'Bengaluru',
            validFrom: '2024-06-01', validTo: '2026-05-31',
            status: 'PENDING',
          },
          pricing: { baseHourly: 450, minDurationHrs: 4, overtimeRate: 700 },
          submittedAt: past3d,
        },
      },

      guards: {
        G001: {
          id: 'G001', userId: 'G001', agencyId: 'AG001',
          name: 'Suresh Kumar', phone: '9876543213',
          experienceYears: 5, languages: ['English', 'Kannada', 'Hindi'],
          skills: ['Event Security', 'Crowd Control'],
          status: 'ACTIVE', verificationStatus: 'VERIFIED',
          rating: 4.7, jobsCompleted: 64,
          documents: {
            aadhaar:  { status: 'VERIFIED', last4: '4321' },
            police:   { status: 'VERIFIED' },
            training: { status: 'VERIFIED' },
          },
        },
        G002: {
          id: 'G002', userId: 'G002', agencyId: 'AG001',
          name: 'Manoj Reddy', phone: '9876543214',
          experienceYears: 3, languages: ['English', 'Kannada', 'Telugu'],
          skills: ['Event Security', 'Access Control'],
          status: 'ACTIVE', verificationStatus: 'VERIFIED',
          rating: 4.3, jobsCompleted: 32,
          documents: {
            aadhaar:  { status: 'VERIFIED', last4: '8765' },
            police:   { status: 'VERIFIED' },
            training: { status: 'VERIFIED' },
          },
        },
        G003: {
          id: 'G003', userId: 'G003', agencyId: 'AG002',
          name: 'Anil Verma', phone: '9876543215',
          experienceYears: 4, languages: ['English', 'Hindi'],
          skills: ['Personal Security'],
          status: 'ACTIVE', verificationStatus: 'PENDING',
          rating: 4.1, jobsCompleted: 20,
          documents: {
            aadhaar:  { status: 'PENDING', last4: '3344' },
            police:   { status: 'PENDING' },
            training: { status: 'VERIFIED' },
          },
        },
      },

      bookings: {
        B0001: {
          id: 'B0001', ref: 'BMG-2612-0001',
          customerId: 'C001', customerName: 'Rahul Sharma',
          categoryId: 'cat_event', categoryName: 'Event Security',
          areaId: 'area_blr_c', areaName: 'Bengaluru Central',
          address: 'MG Road, Bengaluru',
          lat: 12.9756, lng: 77.6045,
          scheduledStart: past3d,
          durationHrs: 8, guardsRequired: 2,
          requirements: 'Corporate event security, 200 guests',
          status: 'COMPLETED',
          agencyId: 'AG001', agencyName: 'SecureX',
          assignedGuardId: 'G001', assignedGuardName: 'Suresh Kumar',
          price: { baseRate: 500, hours: 8, guards: 2, subtotal: 8000, platformFee: 800, tax: 1584, total: 10384 },
          paymentStatus: 'PAID',
          createdAt: past3d,
          timeline: [
            { status: 'REQUEST_RECEIVED', at: past3d, by: 'customer' },
            { status: 'AWAITING_AGENCY',  at: past3d, by: 'system' },
            { status: 'GUARD_ASSIGNED',   at: past3d, by: 'agency' },
            { status: 'CONFIRMED',        at: past3d, by: 'guard' },
            { status: 'EN_ROUTE',         at: past3d, by: 'guard' },
            { status: 'ARRIVED',          at: past3d, by: 'guard' },
            { status: 'ON_DUTY',          at: past3d, by: 'guard' },
            { status: 'COMPLETED',        at: past3d, by: 'guard' },
          ],
        },
      },

      payments: {
        P001: {
          id: 'P001', bookingId: 'B0001', amount: 10384,
          method: 'BANK_TRANSFER', reference: 'NEFT-2026-12-16-001',
          status: 'COLLECTED', recordedBy: 'ADM001', recordedAt: past3d,
        },
      },

      settlements: {
        S001: {
          id: 'S001', agencyId: 'AG001', agencyName: 'SecureX',
          periodStart: '2026-12-01', periodEnd: '2026-12-15',
          gross: 8000, commission: 800, payable: 7200,
          status: 'PAID', paidAt: past3d, reference: 'SETTLE-2026-12-001',
        },
      },

      settings: {
        platformFeePercent: 10,
        gstPercent: 18,
        matchingTimeoutMinutes: 15,
        invoiceIssuer: 'BookMyGuard',
        cancellationRules: 'Free cancellation up to 24h before start. 50% charge within 24h.',
        refundRules: 'Full refund if agency cancels. Pro-rated refund for partial service.',
      },
    };
  },
};