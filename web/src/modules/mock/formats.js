// Starter responses modelled on the documented response shapes of well-known systems.
// Field names, nesting, paging fields and ID formats follow the vendors' public API docs; every value is fictional.
// Used by Mocks -> "From a sample" -> "Start from a known system".

const j = (o) => JSON.stringify(o, null, 2);
const wid = (n) => String(n).padStart(32, '0').replace(/0/g, (c, i) => 'abcdef0123456789'[(i * 7 + n) % 16]);

const workdaySuppliers = `<?xml version="1.0" encoding="UTF-8"?>
<env:Envelope xmlns:env="http://schemas.xmlsoap.org/soap/envelope/" xmlns:wd="urn:com.workday/bsvc">
  <env:Body>
    <wd:Get_Suppliers_Response wd:version="v42.0">
      <wd:Request_Criteria>
        <wd:Transaction_Log_Criteria_Data/>
      </wd:Request_Criteria>
      <wd:Response_Filter>
        <wd:Page>1</wd:Page>
        <wd:Count>2</wd:Count>
      </wd:Response_Filter>
      <wd:Response_Results>
        <wd:Total_Results>2</wd:Total_Results>
        <wd:Total_Pages>1</wd:Total_Pages>
        <wd:Page_Results>2</wd:Page_Results>
        <wd:Page>1</wd:Page>
      </wd:Response_Results>
      <wd:Response_Data>
        <wd:Supplier>
          <wd:Supplier_Reference wd:Descriptor="Northwind Traders">
            <wd:ID wd:type="WID">${wid(11)}</wd:ID>
            <wd:ID wd:type="Supplier_ID">S-0079</wd:ID>
            <wd:ID wd:type="Supplier_Reference_ID">SUP-10045</wd:ID>
          </wd:Supplier_Reference>
          <wd:Supplier_Data>
            <wd:Supplier_ID>S-0079</wd:Supplier_ID>
            <wd:Supplier_Name>Northwind Traders</wd:Supplier_Name>
            <wd:Supplier_Category_Reference wd:Descriptor="Professional Services">
              <wd:ID wd:type="Supplier_Category_ID">PROFESSIONAL_SERVICES</wd:ID>
            </wd:Supplier_Category_Reference>
            <wd:Payment_Terms_Reference wd:Descriptor="Net 30">
              <wd:ID wd:type="Payment_Terms_ID">NET_30</wd:ID>
            </wd:Payment_Terms_Reference>
            <wd:Currency_Reference wd:Descriptor="USD">
              <wd:ID wd:type="Currency_ID">USD</wd:ID>
            </wd:Currency_Reference>
            <wd:Inactive>false</wd:Inactive>
          </wd:Supplier_Data>
        </wd:Supplier>
      </wd:Response_Data>
    </wd:Get_Suppliers_Response>
  </env:Body>
</env:Envelope>`;

const workdayRest = j({ total: 2, data: [
  { id: '3aa5550b7fe348b98d7b5741afc65534', descriptor: 'Olivia Martin', href: 'https://wd2-impl-services1.workday.com/ccx/api/v1/acme/workers/3aa5550b7fe348b98d7b5741afc65534' },
  { id: '5d0d5fbc4b5e41a0a1a7a3c4a5e0b6d1', descriptor: 'Arjun Patel', href: 'https://wd2-impl-services1.workday.com/ccx/api/v1/acme/workers/5d0d5fbc4b5e41a0a1a7a3c4a5e0b6d1' }] });

const sapBp = j({ d: { results: [
  { __metadata: { id: "https://my300000-api.s4hana.ondemand.com/sap/opu/odata/sap/API_BUSINESS_PARTNER/A_BusinessPartner('1000010')", uri: "https://my300000-api.s4hana.ondemand.com/sap/opu/odata/sap/API_BUSINESS_PARTNER/A_BusinessPartner('1000010')", type: 'API_BUSINESS_PARTNER.A_BusinessPartnerType' },
    BusinessPartner: '1000010', Customer: '1000010', Supplier: '', AcademicTitle: '', AuthorizationGroup: '', BusinessPartnerCategory: '2', BusinessPartnerFullName: 'Northwind Traders GmbH', BusinessPartnerGrouping: 'BP02', BusinessPartnerName: 'Northwind Traders GmbH', BusinessPartnerUUID: '00163e5e-1f2a-1eda-b9ab-3c0a1b6f2d4e', CorrespondenceLanguage: 'EN', CreatedByUser: 'CB9980000001', CreationDate: '/Date(1700006400000)/', CreationTime: 'PT09H15M30S', FirstName: '', FormOfAddress: '0003', Industry: '', LastName: '', OrganizationBPName1: 'Northwind Traders GmbH', OrganizationBPName2: '', IsMarkedForArchiving: false, BusinessPartnerIsBlocked: false, to_BusinessPartnerAddress: { __deferred: { uri: "https://my300000-api.s4hana.ondemand.com/sap/opu/odata/sap/API_BUSINESS_PARTNER/A_BusinessPartner('1000010')/to_BusinessPartnerAddress" } } }] } });

const sapSalesOrder = j({ d: { results: [
  { __metadata: { id: "https://my300000-api.s4hana.ondemand.com/sap/opu/odata/sap/API_SALES_ORDER_SRV/A_SalesOrder('4500000123')", uri: "https://my300000-api.s4hana.ondemand.com/sap/opu/odata/sap/API_SALES_ORDER_SRV/A_SalesOrder('4500000123')", type: 'API_SALES_ORDER_SRV.A_SalesOrderType' },
    SalesOrder: '4500000123', SalesOrderType: 'OR', SalesOrganization: '1010', DistributionChannel: '10', OrganizationDivision: '00', SoldToParty: '1000010', CreationDate: '/Date(1700006400000)/', TotalNetAmount: '12480.50', TransactionCurrency: 'EUR', OverallSDProcessStatus: 'A', RequestedDeliveryDate: '/Date(1701302400000)/', PurchaseOrderByCustomer: 'PO-77120' }] } });

const netsuiteList = j({ links: [{ rel: 'self', href: 'https://1234567.suitetalk.api.netsuite.com/services/rest/record/v1/customer' }], count: 2, hasMore: false,
  items: [{ links: [{ rel: 'self', href: 'https://1234567.suitetalk.api.netsuite.com/services/rest/record/v1/customer/107' }], id: '107' },
          { links: [{ rel: 'self', href: 'https://1234567.suitetalk.api.netsuite.com/services/rest/record/v1/customer/108' }], id: '108' }], offset: 0, totalResults: 2 });

const netsuiteCustomer = j({ links: [{ rel: 'self', href: 'https://1234567.suitetalk.api.netsuite.com/services/rest/record/v1/customer/107' }],
  id: '107', entityId: 'CUST-107', companyName: 'Northwind Traders', email: 'accounts@example.com', phone: '555-0142', isPerson: false, isInactive: false, balance: 2450.75, dateCreated: '2025-01-19T13:10:00Z',
  currency: { id: '1', refName: 'USD' }, subsidiary: { id: '1', refName: 'Parent Company', links: [{ rel: 'self', href: 'https://1234567.suitetalk.api.netsuite.com/services/rest/record/v1/subsidiary/1' }] },
  entityStatus: { id: '13', refName: 'CUSTOMER-Closed Won' }, terms: { id: '2', refName: 'Net 30' } });

const salesforce = j({ totalSize: 2, done: true, records: [
  { attributes: { type: 'Account', url: '/services/data/v62.0/sobjects/Account/001Wn00000AbCdEIAV' }, Id: '001Wn00000AbCdEIAV', Name: 'Northwind Traders', Industry: 'Retail', AnnualRevenue: 4200000, BillingCity: 'Seattle', BillingCountry: 'USA', OwnerId: '005Wn00000XyZaBIAZ', CreatedDate: '2025-03-14T09:21:45.000+0000' },
  { attributes: { type: 'Account', url: '/services/data/v62.0/sobjects/Account/001Wn00000AbCdFIAV' }, Id: '001Wn00000AbCdFIAV', Name: 'Contoso Ltd', Industry: 'Technology', AnnualRevenue: 9800000, BillingCity: 'London', BillingCountry: 'UK', OwnerId: '005Wn00000XyZaBIAZ', CreatedDate: '2025-04-02T14:05:10.000+0000' }] });

const dynamics = j({ '@odata.context': 'https://contoso.crm.dynamics.com/api/data/v9.2/$metadata#accounts(name,revenue,accountnumber)', value: [
  { '@odata.etag': 'W/"81052965"', name: 'Northwind Traders', revenue: 4200000, accountnumber: 'ACC-1001', accountid: '78914942-34cb-ed11-b596-0022481d68cd', _transactioncurrencyid_value: '228f42f8-e646-e111-8eb7-78e7d162ced1', modifiedon: '2025-03-14T09:21:45Z' },
  { '@odata.etag': 'W/"81052970"', name: 'Contoso Ltd', revenue: 9800000, accountnumber: 'ACC-1002', accountid: '7c9d1e3a-34cb-ed11-b596-0022481d68cd', _transactioncurrencyid_value: '228f42f8-e646-e111-8eb7-78e7d162ced1', modifiedon: '2025-04-02T14:05:10Z' }] });

const fusion = j({ items: [
  { InvoiceId: 300100119154009, InvoiceNumber: 'INV-10045', InvoiceCurrency: 'USD', PaymentCurrency: 'USD', InvoiceAmount: 4820.5, InvoiceDate: '2025-06-26', BusinessUnit: 'US1 Business Unit', Supplier: 'Northwind Traders', SupplierNumber: '1004', ValidationStatus: 'Validated', PaymentStatus: 'Unpaid', links: [{ rel: 'self', href: 'https://servername.fa.us2.oraclecloud.com/fscmRestApi/resources/11.13.18.05/invoices/300100119154009', name: 'invoices', kind: 'item' }] },
  { InvoiceId: 300100119154010, InvoiceNumber: 'INV-10046', InvoiceCurrency: 'USD', PaymentCurrency: 'USD', InvoiceAmount: 1250, InvoiceDate: '2025-06-27', BusinessUnit: 'US1 Business Unit', Supplier: 'Contoso Ltd', SupplierNumber: '1007', ValidationStatus: 'Needs revalidation', PaymentStatus: 'Unpaid', links: [{ rel: 'self', href: 'https://servername.fa.us2.oraclecloud.com/fscmRestApi/resources/11.13.18.05/invoices/300100119154010', name: 'invoices', kind: 'item' }] }],
  count: 2, hasMore: false, limit: 25, offset: 0, links: [{ rel: 'self', href: 'https://servername.fa.us2.oraclecloud.com/fscmRestApi/resources/11.13.18.05/invoices', name: 'invoices', kind: 'collection' }] });

const servicenow = j({ result: [
  { sys_id: '9de5069c5afe602b2d0f3a4d3c1a8f21', number: 'INC0010001', short_description: 'VPN connection drops every hour', state: '2', priority: '3', urgency: '2', impact: '2', category: 'network', opened_at: '2025-06-26 08:15:42', opened_by: { link: 'https://dev12345.service-now.com/api/now/table/sys_user/6816f79cc0a8016401c5a33be04be441', value: '6816f79cc0a8016401c5a33be04be441' }, assigned_to: '', sys_created_on: '2025-06-26 08:15:42', sys_updated_on: '2025-06-26 09:02:10' }] });

const stripe = j({ object: 'list', url: '/v1/customers', has_more: false, data: [
  { id: 'cus_Nf3kQ2xYzP0aBc', object: 'customer', created: 1750929600, email: 'billing@example.com', name: 'Northwind Traders', currency: 'usd', balance: 0, delinquent: false, livemode: false, metadata: {} }] });

const ebsOrder = j({ OutputParameters: { '@xmlns': 'http://xmlns.oracle.com/apps/ont/rest/OrderAPIs/process_order/', '@xmlns:xsi': 'http://www.w3.org/2001/XMLSchema-instance', X_RETURN_STATUS: 'S', X_MSG_COUNT: 0, X_MSG_DATA: '',
  X_HEADER_REC: { ORDER_NUMBER: 71000123, HEADER_ID: 2048771, ORG_ID: 204, ORDER_TYPE_ID: 1001, SOLD_TO_ORG_ID: 1006, TRANSACTIONAL_CURR_CODE: 'USD', FLOW_STATUS_CODE: 'ENTERED', ORDERED_DATE: '2025-06-26T00:00:00.000-05:00', CUST_PO_NUMBER: 'PO-77120' },
  X_MESSAGES: { X_MESSAGES_ITEM: [{ MESSAGE_TEXT: 'Order 71000123 created successfully.' }] } } });
const ebsOpenIface = `<?xml version="1.0" encoding="UTF-8"?>
<OutputParameters xmlns="http://xmlns.oracle.com/apps/ar/rest/autoinvoice/ra_interface_lines_all">
  <Summary>
    <SuccessCount>1</SuccessCount>
    <ErrorCount>0</ErrorCount>
  </Summary>
  <Result>
    <Output>
      <Index>0</Index>
      <Status>SUCCESS</Status>
    </Output>
  </Result>
</OutputParameters>`;
const sapBpV4 = j({ '@odata.context': '$metadata#BusinessPartner', '@odata.count': 2, value: [
  { BusinessPartner: '1000010', Customer: '1000010', Supplier: '', BusinessPartnerCategory: '2', BusinessPartnerFullName: 'Northwind Traders GmbH', BusinessPartnerGrouping: 'BP02', BusinessPartnerName: 'Northwind Traders GmbH', BusinessPartnerUUID: '00163e5e-1f2a-1eda-b9ab-3c0a1b6f2d4e', CorrespondenceLanguage: 'EN', CreatedByUser: 'CB9980000001', CreationDate: '2023-11-15', CreationTime: '09:15:30Z', IsMarkedForArchiving: false, BusinessPartnerIsBlocked: false },
  { BusinessPartner: '1000011', Customer: '', Supplier: '1000011', BusinessPartnerCategory: '2', BusinessPartnerFullName: 'Contoso Components Ltd', BusinessPartnerGrouping: 'BP03', BusinessPartnerName: 'Contoso Components Ltd', BusinessPartnerUUID: '00163e5e-1f2a-1eda-b9ab-3c0a1b6f9a10', CorrespondenceLanguage: 'EN', CreatedByUser: 'CB9980000001', CreationDate: '2023-11-16', CreationTime: '10:02:11Z', IsMarkedForArchiving: false, BusinessPartnerIsBlocked: false }] });

const odoo = j({ jsonrpc: '2.0', id: 1, result: [
  { id: 14, name: 'Northwind Traders', display_name: 'Northwind Traders', email: 'accounts@example.com', phone: '+1 555-0142', is_company: true, country_id: [233, 'United States'], currency_id: [2, 'USD'], vat: 'US12345678', customer_rank: 3, supplier_rank: 0, active: true, write_date: '2025-06-26 09:30:00' },
  { id: 15, name: 'Contoso Ltd', display_name: 'Contoso Ltd', email: 'ap@example.com', phone: '+44 20 7946 0100', is_company: true, country_id: [232, 'United Kingdom'], currency_id: [3, 'GBP'], vat: 'GB123456789', customer_rank: 0, supplier_rank: 5, active: true, write_date: '2025-06-27 14:05:12' }] });

const sage = j({ $total: 2, $page: 1, $next: null, $back: null, $itemsPerPage: 20, $items: [
  { id: '9f1c2d3e4a5b4c6d8e7f001122334455', displayed_as: 'Northwind Traders (NWT001)', $path: '/contacts/9f1c2d3e4a5b4c6d8e7f001122334455', created_at: '2025-03-04T10:15:00.000Z', updated_at: '2025-06-26T09:30:00.000Z', contact_types: [{ id: 'CUSTOMER', displayed_as: 'Customer', $path: '/contact_types/CUSTOMER' }], name: 'Northwind Traders', reference: 'NWT001', default_sales_ledger_account: { id: '1d3e8b4f7a2c4f69a1b0c5d4e3f20011', displayed_as: 'Sales Type A (4000)', $path: '/ledger_accounts/1d3e8b4f7a2c4f69a1b0c5d4e3f20011' }, balance: '1250.00', currency: { id: 'GBP', displayed_as: 'Pound Sterling (GBP)', $path: '/currencies/GBP' }, email: 'accounts@example.com', telephone: '020 7946 0100' },
  { id: '2a7b9c1d3e5f4a6b8c0d112233445566', displayed_as: 'Contoso Ltd (CON002)', $path: '/contacts/2a7b9c1d3e5f4a6b8c0d112233445566', created_at: '2025-04-12T08:00:00.000Z', updated_at: '2025-06-20T16:45:00.000Z', contact_types: [{ id: 'VENDOR', displayed_as: 'Supplier', $path: '/contact_types/VENDOR' }], name: 'Contoso Ltd', reference: 'CON002', balance: '-480.00', currency: { id: 'GBP', displayed_as: 'Pound Sterling (GBP)', $path: '/currencies/GBP' }, email: 'ap@example.com', telephone: '020 7946 0188' }] });

const infor = j({ program: 'CRS610MI', transaction: 'LstByNumber', metadata: { Fields: ['CUNO', 'CUNM', 'CUA1', 'TOWN', 'CSCD', 'CUCD', 'PYNO'] },
  MIRecord: [
    { RowIndex: 0, NameValue: [{ Name: 'CUNO', Value: 'ACME001' }, { Name: 'CUNM', Value: 'Northwind Traders' }, { Name: 'CUA1', Value: '12 Harbour Road' }, { Name: 'TOWN', Value: 'Gothenburg' }, { Name: 'CSCD', Value: 'SE' }, { Name: 'CUCD', Value: 'SEK' }, { Name: 'PYNO', Value: 'ACME001' }] },
    { RowIndex: 1, NameValue: [{ Name: 'CUNO', Value: 'ACME002' }, { Name: 'CUNM', Value: 'Contoso Components' }, { Name: 'CUA1', Value: '4 Mill Lane' }, { Name: 'TOWN', Value: 'Manchester' }, { Name: 'CSCD', Value: 'GB' }, { Name: 'CUCD', Value: 'GBP' }, { Name: 'PYNO', Value: 'ACME002' }] }] });

const epicor = j({ '@odata.context': 'https://epicor.example.com/server/api/v2/odata/EPIC06/$metadata#Erp.BO.CustomerSvc/Customers', value: [
  { Company: 'EPIC06', CustNum: 1, CustID: 'NWT001', Name: 'Northwind Traders', Address1: '12 Harbour Road', City: 'Austin', State: 'TX', Zip: '78701', Country: 'United States', CurrencyCode: 'USD', TermsCode: 'N30', CreditHold: false, SysRowID: '5f1c2d3e-4a5b-4c6d-8e7f-001122334455', SysRevID: 1048576 },
  { Company: 'EPIC06', CustNum: 2, CustID: 'CON002', Name: 'Contoso Components', Address1: '4 Mill Lane', City: 'Leeds', State: '', Zip: 'LS1 4AB', Country: 'United Kingdom', CurrencyCode: 'GBP', TermsCode: 'N45', CreditHold: false, SysRowID: '8a7b9c1d-3e5f-4a6b-8c0d-112233445566', SysRevID: 1048577 }] });

const qbo = j({ QueryResponse: { Customer: [
  { Id: '58', SyncToken: '0', DisplayName: 'Northwind Traders', CompanyName: 'Northwind Traders', Active: true, Balance: 1250.0, CurrencyRef: { value: 'USD', name: 'United States Dollar' }, PrimaryEmailAddr: { Address: 'accounts@example.com' }, BillAddr: { Id: '98', Line1: '12 Harbour Road', City: 'Austin', CountrySubDivisionCode: 'TX', PostalCode: '78701' }, MetaData: { CreateTime: '2025-03-04T10:15:00-08:00', LastUpdatedTime: '2025-06-26T09:30:00-08:00' } },
  { Id: '59', SyncToken: '2', DisplayName: 'Contoso Ltd', CompanyName: 'Contoso Ltd', Active: true, Balance: 0, CurrencyRef: { value: 'USD', name: 'United States Dollar' }, PrimaryEmailAddr: { Address: 'ap@example.com' }, MetaData: { CreateTime: '2025-04-12T08:00:00-08:00', LastUpdatedTime: '2025-06-20T16:45:00-08:00' } }], startPosition: 1, maxResults: 2 }, time: '2025-06-28T10:00:00.000-08:00' });

const oauth = j({ access_token: 'eyJhbGciOiJub25lIn0.eyJzdWIiOiJtb2NrIn0.', token_type: 'Bearer', expires_in: 3600, scope: 'read write', refresh_token: 'REDACTED-3f9a1c2b' });
const problem = j({ type: 'https://example.com/problems/validation-error', title: 'Validation failed', status: 422, detail: 'The field "amount" must be greater than zero.', instance: '/invoices/INV-10045', errors: [{ field: 'amount', message: 'must be greater than zero' }] });

const RAW = [
  { group: 'Workday', items: [
    { id: 'wd-suppliers', name: 'SOAP: Get_Suppliers', kind: 'xml', method: 'POST', path: '/ccx/service/acme/Resource_Management/v42.0', status: 200, body: workdaySuppliers },
    { id: 'wd-workers', name: 'REST: workers list', kind: 'json', method: 'GET', path: '/ccx/api/v1/acme/workers', status: 200, body: workdayRest }] },
  { group: 'SAP S/4HANA (OData v2)', items: [
    { id: 'sap-bp', name: 'A_BusinessPartner (OData v2)', kind: 'json', method: 'GET', path: '/sap/opu/odata/sap/API_BUSINESS_PARTNER/A_BusinessPartner', status: 200, body: sapBp },
    { id: 'sap-so', name: 'A_SalesOrder (OData v2)', kind: 'json', method: 'GET', path: '/sap/opu/odata/sap/API_SALES_ORDER_SRV/A_SalesOrder', status: 200, body: sapSalesOrder }] },
  { group: 'SAP S/4HANA (OData v4)', items: [
    { id: 'sap4-bp', name: 'BusinessPartner (OData v4)', kind: 'json', method: 'GET', path: '/sap/opu/odata4/sap/api_businesspartner/srvd_a2x/sap/businesspartner/0001/BusinessPartner', status: 200, body: sapBpV4 }] },
  { group: 'Oracle', items: [
    { id: 'ns-list', name: 'NetSuite REST: customer list', kind: 'json', method: 'GET', path: '/services/rest/record/v1/customer', status: 200, body: netsuiteList },
    { id: 'ns-cust', name: 'NetSuite REST: customer record', kind: 'json', method: 'GET', path: '/services/rest/record/v1/customer/107', status: 200, body: netsuiteCustomer },
    { id: 'fusion-inv', name: 'Fusion Financials: invoices', kind: 'json', method: 'GET', path: '/fscmRestApi/resources/11.13.18.05/invoices', status: 200, body: fusion }] },
  { group: 'Oracle E-Business Suite (EBS)', items: [
    { id: 'ebs-order', name: 'ISG REST (PL/SQL): process_order', kind: 'json', method: 'POST', path: '/webservices/rest/OrderAPIs/process_order/', status: 200, body: ebsOrder },
    { id: 'ebs-iface', name: 'ISG REST (open interface): AutoInvoice', kind: 'xml', method: 'POST', path: '/webservices/rest/autoinvoice/RA_INTERFACE_LINES_ALL/', status: 200, body: ebsOpenIface }] },
  { group: 'Other ERP and accounting', items: [
    { id: 'odoo-partner', name: 'Odoo: res.partner (JSON-RPC)', kind: 'json', method: 'POST', path: '/web/dataset/call_kw/res.partner/search_read', status: 200, body: odoo },
    { id: 'sage-contacts', name: 'Sage Accounting: contacts', kind: 'json', method: 'GET', path: '/accounting/v3.1/contacts', status: 200, body: sage },
    { id: 'infor-m3', name: 'Infor M3: CRS610MI/LstByNumber', kind: 'json', method: 'GET', path: '/m3api-rest/v2/execute/CRS610MI/LstByNumber', status: 200, body: infor },
    { id: 'epicor-cust', name: 'Epicor Kinetic: customers (OData)', kind: 'json', method: 'GET', path: '/server/api/v2/odata/EPIC06/Erp.BO.CustomerSvc/Customers', status: 200, body: epicor },
    { id: 'qbo-cust', name: 'QuickBooks Online: customer query', kind: 'json', method: 'GET', path: '/v3/company/9130350000000001/query', status: 200, body: qbo }] },
  { group: 'CRM and service', items: [
    { id: 'sf-acc', name: 'Salesforce: SOQL Account query', kind: 'json', method: 'GET', path: '/services/data/v62.0/query', status: 200, body: salesforce },
    { id: 'd365-acc', name: 'Dynamics 365: accounts', kind: 'json', method: 'GET', path: '/api/data/v9.2/accounts', status: 200, body: dynamics },
    { id: 'snow-inc', name: 'ServiceNow: incident table', kind: 'json', method: 'GET', path: '/api/now/table/incident', status: 200, body: servicenow }] },
  { group: 'General needs', items: [
    { id: 'stripe-list', name: 'Payments: Stripe-style list', kind: 'json', method: 'GET', path: '/v1/customers', status: 200, body: stripe },
    { id: 'oauth', name: 'OAuth 2 token response', kind: 'json', method: 'POST', path: '/oauth2/token', status: 200, body: oauth },
    { id: 'problem', name: 'Error: RFC 7807 problem+json', kind: 'json', method: 'POST', path: '/invoices', status: 422, body: problem }] },
];

// One group per system, shown A to Z: groups by name, then the entries inside each group.
const SYSTEM = { 'd365-acc': 'Dynamics 365', 'epicor-cust': 'Epicor Kinetic', problem: 'General (errors and sign-in)', oauth: 'General (errors and sign-in)', 'infor-m3': 'Infor M3',
  'ns-list': 'NetSuite', 'ns-cust': 'NetSuite', 'odoo-partner': 'Odoo', 'ebs-iface': 'Oracle E-Business Suite (EBS)', 'ebs-order': 'Oracle E-Business Suite (EBS)', 'fusion-inv': 'Oracle Fusion Cloud',
  'qbo-cust': 'QuickBooks Online', 'sage-contacts': 'Sage Accounting', 'sf-acc': 'Salesforce', 'sap-bp': 'SAP S/4HANA', 'sap-so': 'SAP S/4HANA', 'sap4-bp': 'SAP S/4HANA', 'snow-inc': 'ServiceNow',
  'stripe-list': 'Stripe', 'wd-workers': 'Workday', 'wd-suppliers': 'Workday' };
const byName = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
const groups = {};
for (const t of RAW.flatMap(g => g.items)) (groups[SYSTEM[t.id] || 'Other'] ||= []).push(t);
export const FORMATS = Object.entries(groups).map(([group, items]) => ({ group, items: items.sort((a, b) => byName(a.name, b.name)) })).sort((a, b) => byName(a.group, b.group));
