import { createContext, useContext, useEffect, useMemo, useState } from 'react';

// Arabic is the source language: t('النص') returns the Arabic text, or its English translation
// below when English is selected. {name} placeholders are filled from the second argument.
const EN = {
  // brand & shell
  'مياه بسمة': 'Basma Water',
  'بسمة': 'Basma',
  '💧 بسمة': '💧 Basma',
  '💧 مياه بسمة': '💧 Basma Water',
  '+ طلب جديد': '+ New order',
  'التسوية: {n}': 'Adjustment: {n}',
  'خروج': 'Sign out',
  'جارٍ التحميل…': 'Loading…',
  'حدث خطأ': 'Something went wrong',
  'حدث خطأ في الصفحة': 'Something went wrong on this page',
  'إذا كانت ترجمة Google في المتصفح مفعّلة لهذا الموقع فأوقفها — للتطبيق زر لغة خاص به.': "If Google Translate is on for this site in your browser, turn it off — the app has its own language button.",
  'إعادة التحميل': 'Reload',
  'English': 'English',
  'العربية': 'العربية',
  'ر.س': 'SAR',

  // navigation
  'الرئيسية': 'Home', 'الطلبات': 'Orders', 'العملاء': 'Customers', 'الآجل': 'Credit',
  'الكاش': 'Cash', 'المخزون': 'Stock', 'المشتريات': 'Purchases', 'المصروفات': 'Expenses',
  'التقارير': 'Reports', 'المستخدمون': 'Users', 'توصيلاتي': 'My deliveries', 'الكاش معي': 'My cash',

  // statuses, sources, levels
  'جديد': 'New', 'مع السائق': 'With driver', 'مُسلَّم': 'Delivered', 'ملغي': 'Cancelled',
  'اتصال': 'Phone call', 'واتساب': 'WhatsApp', 'الموقع الإلكتروني': 'Website', 'مباشر': 'Walk-in', 'إكسل': 'Excel',
  'ضمن المهلة': 'Within terms', 'أكثر من أسبوع': 'Over a week', 'أسبوعان فأكثر': 'Two weeks+', '30 يوم فأكثر': '30 days+',
  'كاش': 'Cash', 'تحويل': 'Transfer', 'آجل': 'Credit', 'سائق': 'Driver', 'إدارة': 'Admin',

  // public order page
  'اطلب مياهك ونوصلها لباب بيتك في الرياض': 'Order your water and we deliver it to your door in Riyadh',
  'تم استلام طلبك ✅': 'Order received ✅',
  'رقم الطلب': 'Order number',
  'الإجمالي': 'Total',
  'بنتواصل معك لتأكيد موعد التوصيل. الدفع عند الاستلام كاش أو تحويل.': "We'll contact you to confirm the delivery time. Pay on delivery, cash or transfer.",
  'طلب جديد': 'New order',
  'الاسم': 'Name',
  'رقم الجوال': 'Mobile number',
  'الحي': 'District',
  'العنوان أو وصف الموقع': 'Address or directions',
  'الصنف': 'Product',
  'الكمية': 'Quantity',
  'ملاحظات': 'Notes',
  'الإجمالي: {v}': 'Total: {v}',
  'جارٍ الإرسال…': 'Sending…',
  'أرسل الطلب': 'Place order',
  'الدفع عند الاستلام — كاش أو تحويل بنكي': 'Pay on delivery — cash or bank transfer',
  'دخول الموظفين': 'Staff sign-in',

  // login & setup
  'دخول الإدارة والسائقين': 'Sign in for admins and drivers',
  'كلمة المرور': 'Password',
  'دخول': 'Sign in',
  'الإعداد الأول: إنشاء حساب المدير والمستخدمين': 'First-time setup: create the admin and users',
  'الإعداد الأول — إنشاء المستخدمين': 'First-time setup — create users',
  'تم إنشاء {n} مستخدم ✅': '{n} users created ✅',
  'تسجيل الدخول': 'Sign in',
  'تم الإعداد مسبقًا. أضف مستخدمين جددًا من صفحة «المستخدمون» بعد تسجيل الدخول.': 'Setup is already done. Add new users from the Users page after signing in.',
  'رمز الإعداد': 'Setup code',
  'المستخدم 1 — مدير النظام (مطلوب)': 'User 1 — administrator (required)',
  'المستخدم {n} (اختياري)': 'User {n} (optional)',
  'الجوال (اسم الدخول)': 'Mobile (sign-in name)',
  'كلمة المرور (8 أحرف على الأقل)': 'Password (at least 8 characters)',
  'إنشاء المستخدمين': 'Create users',

  // dashboard
  'طلبات مفتوحة ({n})': 'Open orders ({n})',
  'اليوم': 'Today', 'هذا الشهر': 'This month', 'المبيعات': 'Sales', 'طلبات مُسلَّمة': 'Delivered orders',
  'حوالات': 'Transfers', 'الربح الإجمالي': 'Gross profit', 'صافي الربح': 'Net profit',
  'الكاش مع السائقين': 'Cash with drivers', 'مديونية العملاء': 'Customer credit',
  'رصيد سالب: لم يُسجَّل رصيد أول المدة أو المشتريات. سجّل جردًا من صفحة المخزون.':
    'Negative stock: no opening stock or purchases were recorded. Record a stock count on the Stock page.',
  'أقدم المديونيات': 'Oldest debts',
  'لا توجد مديونيات 🎉': 'No debts 🎉',
  '{n} يوم · {level}': '{n} days · {level}',
  'أعلى العملاء سحبًا': 'Top customers',

  // orders
  'مفتوحة': 'Open', 'مُسلَّمة': 'Delivered', 'ملغاة': 'Cancelled', 'الكل': 'All',
  'التاريخ': 'Date', 'لا توجد طلبات': 'No orders',
  'ابحث بالجوال أو الاسم أو الحي': 'Search by mobile, name or district',
  'بدون جوال': 'No mobile', 'عليه {v}': 'Owes {v}', 'تغيير': 'Change',
  'عميل حالي': 'Existing customer', 'عميل جديد': 'New customer', 'الجوال': 'Mobile', 'العنوان': 'Address',
  'مصدر الطلب': 'Order source', 'السائق': 'Driver', '— لاحقًا —': '— later —', 'موعد التوصيل': 'Delivery date',
  'حفظ الطلب': 'Save order', 'إلغاء الطلب؟': 'Cancel this order?',
  '📞 اتصال': '📞 Call', '📍 الموقع': '📍 Location',
  'المصدر: {v}': 'Source: {v}', 'الموعد: {v}': 'Scheduled: {v}', 'سُلِّم: {v}': 'Delivered: {v}',
  'فوارغ مستلمة: {n}': 'Empties collected: {n}', 'فوارغ عند العميل: {n}': 'Empties at customer: {n}',
  'المدفوع: {v}': 'Paid: {v}', 'رصيد العميل المستحق: {v}': 'Customer balance due: {v}',
  '— بدون —': '— none —', 'إلغاء الطلب': 'Cancel order',

  // deliver form
  'تسليم الطلب': 'Deliver order', 'الفوارغ المستلمة': 'Empties collected', 'المبلغ المستلم': 'Amount received',
  'رقم الحوالة / البنك': 'Transfer number / bank',
  'الباقي {v} يُسجَّل آجلًا على العميل': 'The remaining {v} is recorded as credit for the customer',
  'تاريخ التسليم (اتركه فارغًا لليوم)': 'Delivery date (leave empty for today)',
  'تم التسليم ✓': 'Delivered ✓',

  // customers
  'بحث بالاسم أو الجوال أو الحي': 'Search by name, mobile or district',
  'بحث': 'Search', '+ عميل': '+ Customer', '{n} عميل': '{n} customers', '{n} طلب': '{n} orders',
  'رابط الموقع (قوقل ماب)': 'Location link (Google Maps)', 'الفوارغ عند العميل': 'Empties at customer',
  'حفظ': 'Save', 'تسجيل دفعة': 'Record payment', 'المبلغ': 'Amount', 'حفظ الدفعة': 'Save payment',
  'حذف الدفعة؟': 'Delete this payment?',
  'السلام عليكم {name}، نذكّركم بالمبلغ المستحق لمياه بسمة: {v} ريال. شاكرين لكم.':
    'السلام عليكم {name}، نذكّركم بالمبلغ المستحق لمياه بسمة: {v} ريال. شاكرين لكم.',
  'المسحوبات': 'Billed', 'المدفوع': 'Paid', 'المتبقي': 'Balance', 'فوارغ عنده': 'Empties held',
  'آخر سحب قبل {n} يوم · {level}': 'Last order {n} days ago · {level}',
  'تذكير واتساب': 'WhatsApp reminder', '+ طلب': '+ Order', 'تعديل': 'Edit',
  'كشف الحساب': 'Statement', 'لا توجد حركات': 'No transactions', 'البيان': 'Details',
  'مدين': 'Debit', 'دائن': 'Credit', 'الرصيد': 'Balance', 'حذف': 'Delete',
  'طلب {n}': 'Order {n}', 'دفعة {m}': 'Payment ({m})',
  'إجمالي الآجل': 'Total credit', 'عدد العملاء': 'Customers',
  'الأقدم سحبًا أولًا. أصفر أكثر من 7 أيام، برتقالي 14، أحمر 30.': 'Oldest first. Yellow: over 7 days, orange: 14, red: 30.',
  'آخر سحب {d} ({n} يوم)': 'Last order {d} ({n} days)',

  // customers by product (Excel columns)
  'تعديل العميل {code}': 'Edit customer {code}', 'إغلاق': 'Close',
  'منزل': 'Home', 'شركة': 'Company', 'كل العملاء': 'All customers', '← كل الأصناف': '← All products',
  'النوع': 'Type', 'كود العميل': 'Code', 'الموقع': 'Location',
  'مشتريات الصنف': 'Product purchases', 'إجمالي المشتريات': 'Total purchases', 'إجمالي المدفوع': 'Total paid',
  'المتبقي (المديونية)': 'Balance (owed)', 'آخر سحب': 'Last order', 'أيام منذ آخر سحب': 'Days since last order',
  'حالة الآجل': 'Credit status', 'مسدّد': 'Paid up', '—': '—',
  'ألوان الصفوف كما في ملف الإكسل: أصفر أكثر من 7 أيام، برتقالي 14 يومًا فأكثر، أحمر 30 يومًا فأكثر — للعملاء الذين عليهم مبالغ.':
    'Row colours as in the Excel workbook: yellow over 7 days, orange 14 days or more, red 30 days or more — for customers who owe money.',

  // products / stock
  '+ صنف': '+ Product', 'البيع': 'Price', 'التكلفة': 'Cost', 'الهامش': 'Margin', 'جرد': 'Count',
  'مسترجع': 'returnable',
  'التكلفة = سعر الشراء + التعبئة + النقل + العمالة للوحدة. تُستخدم لحساب الربح.':
    'Cost = purchase price + packing + transport + labour per unit. Used to calculate profit.',
  'الكود': 'Code', 'سعر البيع': 'Selling price', 'تكلفة الوحدة': 'Unit cost',
  'جالون مسترجع (تتبع الفوارغ)': 'Returnable gallon (track empties)', 'نشط': 'Active', 'إلغاء': 'Cancel',
  'جرد {name}': 'Stock count: {name}', 'الرصيد في النظام: {n}': 'Stock in the system: {n}',
  'الكمية الفعلية بعد العد': 'Actual quantity counted', 'السبب': 'Reason',

  // purchases
  'تسجيل مشتريات': 'Record a purchase', 'المورد': 'Supplier', 'سعر الوحدة': 'Unit cost',
  'حفظ (يضيف للمخزون)': 'Save (adds to stock)', 'لا توجد مشتريات بعد': 'No purchases yet', 'بدون مورد': 'No supplier',

  // expenses
  'وقود': 'Fuel', 'رواتب': 'Salaries', 'صيانة': 'Maintenance', 'إيجار': 'Rent', 'كهرباء ومياه': 'Utilities',
  'تغليف': 'Packaging', 'أخرى': 'Other', 'مصروف جديد': 'New expense', 'التصنيف': 'Category',
  'الشهر': 'Month', 'حذف المصروف؟': 'Delete this expense?',

  // cash
  'الكاش الذي استلمه السائقون من العملاء ولم يُسلَّم للمكتب بعد.': 'Cash drivers collected from customers and have not handed to the office yet.',
  'لا يوجد كاش معلّق ✅': 'No cash outstanding ✅',
  'استلام {v} من {name}؟': 'Receive {v} from {name}?',
  'استلمت المبلغ': 'Cash received',

  // users & import
  'مستخدم جديد': 'New user', 'إضافة': 'Add', 'إيقاف': 'Deactivate', 'تفعيل': 'Activate',
  'كلمة مرور جديدة لـ {name} (8 أحرف على الأقل)': 'New password for {name} (at least 8 characters)',
  'تم التغيير': 'Changed',
  'استيراد بيانات الإكسل': 'Import Excel data',
  'اختر ملف import.json المستخرج من ملف الإكسل (العملاء، الأصناف، المبيعات). يمكن تكرار الاستيراد بأمان — لا تتكرر البيانات.':
    'Choose the import.json file extracted from the Excel workbook (customers, products, sales). Importing again is safe — nothing is duplicated.',
  'أو الصق محتوى الملف هنا': 'Or paste the file contents here',
  'بيانات الاستيراد': 'Import data', 'استيراد النص': 'Import text', 'النص ليس JSON صالحًا': 'The text is not valid JSON',
  'تم: {c} عميل جديد، {p} صنف جديد، {s} عملية بيع': 'Done: {c} new customers, {p} new products, {s} sales',
  ' (تخطّي {n} موجودة مسبقًا)': ' ({n} already there, skipped)',

  // reports
  'لا توجد حركات في هذا الشهر': 'No activity this month', 'طلبات': 'Orders', 'تكلفة المنتج': 'Product cost',
  'مجمل الربح': 'Gross profit', 'الصافي': 'Net',

  // driver
  'توصيلات اليوم ({n})': "Today's deliveries ({n})", 'تحديث': 'Refresh',
  'لا توجد توصيلات مسندة لك الآن': 'No deliveries assigned to you right now',
  '📍 خريطة': '📍 Map', 'تسليم': 'Deliver',
  'سلّمت اليوم {n} طلب بقيمة {v}': 'Delivered today: {n} orders worth {v}',
  'عليه سابقًا: {v}': 'Previously owes: {v}',
  'تم التسليم ✅': 'Delivered ✅',
  'كاش معك لم يُسلَّم للمكتب': 'Cash you hold, not yet handed to the office',

  // server messages (shown in error boxes)
  'سجّل الدخول أولًا': 'Please sign in first',
  'هذه الصفحة للإدارة فقط': 'This page is for admins only',
  'رقم الجوال أو كلمة المرور غير صحيحة': 'Wrong mobile number or password',
  'رقم الجوال غير صالح (05XXXXXXXX)': 'Invalid mobile number (05XXXXXXXX)',
  'للكميات الكبيرة تواصل معنا عبر الواتساب': 'For large quantities please contact us on WhatsApp',
  'حدث خطأ في الخادم': 'Server error',
  'غير موجود': 'Not found',
  'القيمة مستخدمة مسبقًا': 'This value is already in use',
  'العميل غير موجود': 'Customer not found',
  'السائق غير موجود': 'Driver not found',
  'الطلب غير موجود': 'Order not found',
  'الصنف غير موجود': 'Product not found',
  'صنف غير موجود': 'Product not found',
  'الدفعة غير موجودة': 'Payment not found',
  'المستخدم غير موجود': 'User not found',
  'أضف صنفًا واحدًا على الأقل': 'Add at least one product',
  'الكمية غير صالحة': 'Invalid quantity',
  'السعر غير صالح': 'Invalid price',
  'المبلغ غير صالح': 'Invalid amount',
  'هذا الطلب ليس لك': 'This order is not assigned to you',
  'الطلب مُسلَّم مسبقًا': 'The order was already delivered',
  'الطلب ملغي': 'The order is cancelled',
  'لا يمكن تسليم طلب بدون كميات — ألغِ الطلب بدلًا من ذلك': 'An order cannot be delivered without quantities — cancel it instead',
  'عدد الفوارغ غير صالح': 'Invalid number of empties',
  'طريقة الدفع غير صالحة': 'Invalid payment method',
  'على هذا الطلب دفعة مسجّلة — احذف الدفعة أولًا': 'This order has a recorded payment — delete the payment first',
  'اختر العميل': 'Choose a customer',
  'لا يمكن تعديل طلب مُسلَّم أو ملغي': 'A delivered or cancelled order cannot be edited',
  'تغيّرت حالة الطلب — حدّث الصفحة': 'The order status changed — refresh the page',
  'يوجد عميل بنفس رقم الجوال': 'A customer with this mobile number already exists',
  'يوجد عميل آخر بنفس رقم الجوال': 'Another customer has this mobile number',
  'الكود مستخدم': 'This code is already used',
  'رقم الجوال مطلوب': 'Mobile number is required',
  'كلمة المرور 8 أحرف على الأقل': 'Password must be at least 8 characters',
  'الرقم مستخدم': 'This number is already used',
  'لا يمكنك إيقاف حسابك': 'You cannot deactivate your own account',
  'ملف الاستيراد غير صالح': 'Invalid import file',
  'الإعداد غير مفعّل': 'Setup is not enabled',
  'رمز الإعداد غير صحيح': 'Wrong setup code',
  'تم الإعداد مسبقًا — سجّل الدخول': 'Setup is already done — sign in',
  'أدخل من مستخدم واحد إلى 5 مستخدمين': 'Enter between 1 and 5 users',
  'أحد أرقام الجوال مستخدم مسبقًا': 'One of the mobile numbers is already used',

  // coupons, offers, subscriptions, public shop
  'كل أسبوع': 'Every week',
  'كل أسبوعين': 'Every 2 weeks',
  'كل شهر': 'Every month',
  'كل {n} يوم': 'Every {n} days',
  'بانتظار التأكيد': 'Awaiting confirmation',
  'فعّال': 'Active',
  'موقوف مؤقتًا': 'Paused',
  'دفاتر كوبونات مسبقة الدفع مثل عروض المنهل: العميل يدفع مرة ويُخصم جالون من رصيده مع كل توصيلة.': 'Prepaid coupon booklets, like Al Manhal\'s offers: the customer pays once and each delivered gallon comes off their balance.',
  '+ عرض': '+ Offer',
  'لا توجد عروض بعد': 'No offers yet',
  '{c} كوبون': '{c} coupons',
  '{n} مجانًا': '{n} free',
  '{v} للجالون': '{v} per gallon',
  'موقوف': 'Off',
  'ظاهر في الموقع': 'On the website',
  'للمكتب فقط': 'Office only',
  'تعديل العرض': 'Edit offer',
  'عرض جديد': 'New offer',
  'اسم العرض': 'Offer name',
  'دفتر 25 كوبون + 2 جالون مجانًا': '25-coupon booklet + 2 free gallons',
  'الاسم بالإنجليزية': 'English name',
  'عدد الكوبونات': 'Coupons',
  'جوالين مجانية': 'Free gallons',
  'سعر العرض': 'Offer price',
  'يحصل العميل على {n} جالون — {v} للجالون': 'Customer gets {n} gallons — {v} per gallon',
  'يظهر في صفحة الطلب للعملاء': 'Show on the customer order page',
  'العرض متاح': 'Offer available',
  'شراء دفتر': 'Booklet bought',
  'توصيلة': 'Delivery',
  '🎟️ الكوبونات': '🎟️ Coupons',
  '{n} جالون مدفوع مسبقًا': '{n} prepaid gallons',
  'بيع دفتر كوبونات': 'Sell a coupon booklet',
  'تعديل الرصيد': 'Adjust balance',
  'أضف عرضًا أولًا': 'Add an offer first',
  'العرض': 'Offer',
  'يُضاف {n} جالون لرصيد العميل ويُسجَّل {v} في حسابه': '{n} gallons are added to the customer\'s balance and {v} is charged to their account',
  'تأكيد البيع': 'Confirm sale',
  'الكمية (+ أو −)': 'Quantity (+ or −)',
  'جوالين': 'Gallons',
  'التكرار': 'Frequency',
  'التوصيل القادم': 'Next delivery',
  'إلغاء الاشتراك؟': 'Cancel the subscription?',
  'تأكيد': 'Confirm',
  'إيقاف مؤقت': 'Pause',
  'استئناف': 'Resume',
  'إلغاء الاشتراك': 'Cancel subscription',
  '🔁 الاشتراكات': '🔁 Subscriptions',
  '+ اشتراك': '+ Subscription',
  'توصيل تلقائي كل أسبوع أو أسبوعين أو شهر — يُنشئ النظام الطلب في موعده.': 'Automatic delivery every week, 2 weeks or month — the system creates the order on the day.',
  'التوصيل القادم: {d}': 'Next delivery: {d}',
  'أُنشئ {n} طلب': '{n} order(s) created',
  'اشتراكات فعّالة': 'Active subscriptions',
  'مستحقة اليوم': 'Due today',
  'جوالين أسبوعيًا (تقريبًا)': 'Gallons per week (approx.)',
  'أنشئ طلبات اليوم الآن': 'Create today\'s orders now',
  'الكل (عدا الملغي)': 'All (except cancelled)',
  'يُنشئ النظام طلبات الاشتراكات المستحقة تلقائيًا كل ساعة. لإضافة اشتراك افتح صفحة العميل.': 'The system creates orders for due subscriptions every hour. To add a subscription, open the customer\'s page.',
  'لا توجد اشتراكات': 'No subscriptions',
  'من الموقع': 'from the website',
  '🎟️ {n} كوبون': '🎟️ {n} coupons',
  'تتبّع طلبك': 'Track your order',
  'تتبّع': 'Track',
  'سُلِّم في {d}': 'Delivered on {d}',
  'موعد التوصيل: {d}': 'Delivery date: {d}',
  '🎟️ رصيدك: {n} جالون مدفوع مسبقًا': '🎟️ Your balance: {n} prepaid gallons',
  'المطلوب: {v}': 'Amount due: {v}',
  '🔁 طلبت توصيلًا {f} — بنأكده معك.': '🔁 You asked for delivery {f} — we\'ll confirm it with you.',
  'احتفظ برقم الطلب لتتبّعه من أسفل الصفحة.': 'Keep the order number to track it at the bottom of the page.',
  '1. اختر منتجاتك': '1. Choose your products',
  '2. وفّر مع دفاتر الكوبونات': '2. Save with coupon booklets',
  'ادفع مرة واحدة ونخصم جالونًا من رصيدك مع كل توصيلة.': 'Pay once and we take one gallon off your balance with each delivery.',
  '✓ مختار': '✓ Selected',
  'اختر': 'Select',
  '{n}. كم مرة نوصل لك؟': '{n}. How often should we deliver?',
  'مرة واحدة': 'Once',
  'التوصيل الدوري لصنف واحد — اختر صنفًا واحدًا لتفعيله.': 'Regular delivery is for one product — choose just one to turn it on.',
  '{n}. بياناتك': '{n}. Your details',
  'الجوالين من الكوبونات': 'Gallons paid by coupons',
  'المطلوب عند الاستلام': 'Due on delivery',
  '🔁 ثم {f}: {v} لكل توصيلة': '🔁 Then {f}: {v} per delivery',
  'بيع العرض المطلوب: {n} ({v})': 'Sell the requested offer: {n} ({v})',
  'اخصم من كوبونات العميل ({n} متاح)': 'Use the customer\'s coupons ({n} left)',
  '{n} جالون تُخصم من الكوبونات': '{n} gallons come off the coupons',
  'الكوبونات والاشتراكات': 'Coupons and subscriptions',
  'كوبونات لدى العملاء': 'Coupons held by customers',
  'دفاتر مباعة هذا الشهر': 'Booklets sold this month',
  '🎟️ {n} بالكوبونات': '🎟️ {n} by coupons',
  'طلب العميل العرض: {n} ({v})': 'Customer asked for the offer: {n} ({v})',
  'طلب من اشتراك دوري': 'Order from a subscription',
  'دفتر كوبونات: {n}': 'Coupon booklet: {n}',
  'كوبونات متبقية': 'Coupons left',
  'الاشتراكات': 'Subscriptions',
  'العروض والكوبونات': 'Offers & coupons',
  'اشتراك': 'Subscription',
  'العرض غير موجود': 'Offer not found',
  'مدة التكرار غير صالحة': 'Invalid frequency',
  'الاشتراك الدوري لصنف واحد فقط': 'A subscription is for one product only',
  'الملاحظات': 'Notes',
  'أدخل رقم الطلب ورقم الجوال': 'Enter the order number and mobile number',
  'لم نجد طلبًا بهذا الرقم والجوال': 'No order found with this number and mobile',
  'رابط الموقع': 'Location link',
  'العميل': 'Customer',
  'العبوات المجانية': 'Free gallons',
  'عدد الكوبونات غير صالح': 'Invalid number of coupons',
  'رصيد الكوبونات لا يكفي': 'Not enough coupons',
  'تاريخ التوصيل القادم': 'Next delivery date',
  'الحالة غير صالحة': 'Invalid status',
  'الاشتراك غير موجود': 'Subscription not found',
  'لا يوجد عرض مطلوب في هذا الطلب': 'This order has no requested offer',
  'رصيد الكوبونات تغيّر — حدّث الصفحة': 'The coupon balance changed — refresh the page',
  'كوبونات هذا العرض استُخدمت في طلبات أخرى': 'This booklet\'s coupons were used on other orders',
  // landing page, drivers, product photos
  'توصيل سريع': 'Fast delivery',
  'توصيل في نفس اليوم لجميع أحياء الرياض': 'Same-day delivery across Riyadh',
  'مياه نقية ومضمونة': 'Pure, trusted water',
  'مياه معالجة بأعلى معايير الجودة والنقاء': 'Treated to the highest quality and purity standards',
  'أسعار منافسة': 'Competitive prices',
  'أسعار خاصة للأفراد والجملة': 'Special prices for homes and wholesale',
  'اشتراكات مريحة': 'Easy subscriptions',
  'نوصل لك بانتظام بدون ما تطلب كل مرة': 'Regular delivery without ordering every time',
  'الجالون الفاضي مجانًا': 'Empty gallon free',
  'لا حاجة لشراء الجالون — نوفره لك': 'No need to buy the bottle — we provide it',
  'الدفع عند الاستلام': 'Pay on delivery',
  'كاش أو تحويل بنكي — بالطريقة اللي تناسبك': 'Cash or bank transfer — whatever suits you',
  'المنازل والأفراد': 'Homes and families',
  'اطلب عدد الجوالين اللي تحتاجه وقت ما تحب.': 'Order as many gallons as you need, whenever you like.',
  'الشركات والمساجد والمدارس': 'Companies, mosques and schools',
  'أسعار خاصة للكميات الكبيرة والتوريد المنتظم.': 'Special prices for large quantities and regular supply.',
  'دفاتر الكوبونات': 'Coupon booklets',
  'ادفع مرة واحدة ونخصم جالونًا مع كل توصيلة.': 'Pay once and we take one gallon off with each delivery.',
  'أقل': 'Less',
  'أكثر': 'More',
  'المنتجات': 'Products',
  'العروض': 'Offers',
  'كيف نخدمك': 'How we serve you',
  'تتبّع الطلب': 'Track order',
  'تواصل معنا': 'Contact us',
  'للمياه': 'Water',
  'اطلب الآن': 'Order now',
  'القائمة': 'Menu',
  'توصيل سريع لجميع أنحاء الرياض': 'Fast delivery all over Riyadh',
  'راحة بيتك تبدأ من قطرة…': 'Your home\'s comfort starts with a drop…',
  'بسمة للمياه': 'Basma Water',
  'مياه نقية – توصيل سريع – اشتراك يوفر عليك الوقت والجهد': 'Pure water – fast delivery – subscriptions that save you time and effort',
  'توصيل دوري': 'Regular delivery',
  'الجالون من {v} فقط': 'Gallons from just {v}',
  'منتجاتنا': 'Our products',
  'اختر منتجاتك': 'Choose your products',
  'الأسعار شاملة التوصيل — الجالون الفاضي مجانًا': 'Prices include delivery — the empty gallon is free',
  'أضف للسلة': 'Add to cart',
  'وفّر مع دفاتر الكوبونات': 'Save with coupon booklets',
  'خدمات تناسب احتياجك': 'Services that fit your needs',
  'اختر منتجاتك أو عرضًا': 'Choose products or an offer',
  'أرسل بياناتك وحدد كم مرة نوصل': 'Send your details and choose how often',
  'نوصل لبابك وتدفع عند الاستلام': 'We deliver to your door, you pay on delivery',
  'الطلب': 'Order',
  'أكمل طلبك': 'Complete your order',
  'كم مرة نوصل لك؟': 'How often should we deliver?',
  'بياناتك': 'Your details',
  'سلتك': 'Your cart',
  'السلة فارغة — ': 'Your cart is empty — ',
  'نسعد بخدمتك': 'Happy to serve you',
  'واتساب مباشر': 'WhatsApp',
  'اتصال مباشر': 'Call us',
  'نخدم جميع أنحاء الرياض': 'We serve all of Riyadh',
  'المنازل · الشركات · المساجد · المدارس · الاستراحات': 'Homes · companies · mosques · schools · rest houses',
  'مياه نقية بتوصيل سريع واشتراكات مريحة لجميع أنحاء الرياض.': 'Pure water, fast delivery and easy subscriptions across Riyadh.',
  '{n} في السلة': '{n} in cart',
  'أكمل الطلب ←': 'Checkout →',
  'طلبات مسلّمة': 'Delivered orders',
  'المحصّل كاش': 'Cash collected',
  'كاش لم يُسلَّم': 'Cash not handed over',
  'لا يوجد سائقون — أضفهم من صفحة المستخدمين.': 'No drivers yet — add them on the Users page.',
  'وحدات': 'Units',
  'كاش معه': 'Cash held',
  'تعديل الملف': 'Edit profile',
  'المركبة': 'Vehicle',
  'مثال: هايلكس — أ ب ج 1234': 'e.g. Hilux — ABC 1234',
  'تاريخ الالتحاق': 'Joined on',
  'منطقة التوصيل': 'Delivery area',
  'الأحياء التي يغطيها': 'Districts covered',
  'منذ {d}': 'Since {d}',
  'المحصّل': 'Collected',
  'آجل على العملاء': 'Left on credit',
  'فوارغ مستلمة': 'Empties collected',
  'عملاء خدمهم': 'Customers served',
  'أيام عمل': 'Days worked',
  'كوبونات مستخدمة': 'Coupons used',
  'كاش لم يُسلَّم (الكل)': 'Cash not handed over (all time)',
  'منذ البداية: {n} طلب · {v}': 'All time: {n} orders · {v}',
  'الأصناف هذا الشهر': 'Products this month',
  'القيمة': 'Value',
  'يومًا بيوم': 'Day by day',
  'لا توجد توصيلات في هذا الشهر': 'No deliveries this month',
  'التوصيلات': 'Deliveries',
  '{n} وحدة': '{n} units',
  'الحجم': 'Size',
  'مثال: 18.9 لتر': 'e.g. 18.9 L',
  'وصف قصير (يظهر للعملاء)': 'Short description (shown to customers)',
  'احفظ الصنف أولًا ثم أضف صورته.': 'Save the product first, then add its photo.',
  'تغيير الصورة': 'Change photo',
  'رفع صورة': 'Upload photo',
  'حذف الصورة': 'Remove photo',
  'جارٍ الرفع…': 'Uploading…',
  'صورة مربعة بخلفية فاتحة تظهر أفضل. بدون صورة يظهر رسم للمنتج.': 'A square photo on a light background looks best. Without a photo, a drawing of the product is shown.',
  'اختر ملف صورة': 'Choose an image file',
  'تعذّر قراءة الصورة': 'Could not read the image',
  'السائقون': 'Drivers',
  'ملفي ومبيعاتي': 'My profile & sales',
  'الوصف': 'Description',
  'الصورة غير صالحة (WebP أو PNG أو JPEG)': 'Invalid image (WebP, PNG or JPEG)',
  'حجم الصورة كبير — الحد 600 كيلوبايت': 'Image too large — limit is 600 KB',
  'غير مسموح': 'Not allowed',
  // field names used inside server messages
  'المرجع': 'Reference', 'الفوارغ': 'Empties', 'اسم الصنف': 'Product name', 'اسم العميل': 'Customer name',
  'ملاحظة': 'Note', 'id': 'ID',
};

// Server messages built from a field name: "<field> غير صالح" etc.
const PATTERNS = [
  [/^(.+) غير صالح$/, (f) => `${f} is invalid`],
  [/^(.+) مطلوب$/, (f) => `${f} is required`],
  [/^(.+) طويل جدًا$/, (f) => `${f} is too long`],
  [/^اسم المستخدم (\d+) مطلوب$/, (n) => `Name of user ${n} is required`],
  [/^جوال المستخدم (\d+) غير صالح \(05XXXXXXXX\)$/, (n) => `Mobile of user ${n} is invalid (05XXXXXXXX)`],
  [/^جوال المستخدم (\d+) مكرر$/, (n) => `Mobile of user ${n} is repeated`],
  [/^كلمة مرور المستخدم (\d+): 8 أحرف على الأقل$/, (n) => `Password of user ${n}: at least 8 characters`],
];

let current = 'ar';
const STORE = 'basma-lang';

export function translate(text, vars, lang = current) {
  if (text == null) return text;
  let out = lang === 'en' ? (EN[text] ?? text) : text;
  if (lang === 'en' && out === text && /[\u0600-\u06FF]/.test(text)) {
    for (const [re, fn] of PATTERNS) {
      const m = text.match(re);
      if (m) { out = fn(...m.slice(1).map((x) => EN[x] ?? x)); break; }
    }
  }
  if (vars) out = out.replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? `{${k}}`));
  return out;
}

const LangCtx = createContext({ lang: 'ar', setLang: () => {}, t: translate });

function initialLang() {
  try {
    const saved = localStorage.getItem(STORE);
    if (saved === 'ar' || saved === 'en') return saved;
  } catch { /* storage unavailable */ }
  return 'ar';
}

export function LangProvider({ children }) {
  const [lang, setLangState] = useState(initialLang);
  current = lang;
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    document.title = translate('مياه بسمة', null, lang);
  }, [lang]);
  const value = useMemo(() => ({
    lang,
    setLang: (l) => {
      try { localStorage.setItem(STORE, l); } catch { /* ignore */ }
      current = l;
      setLangState(l);
    },
    t: (text, vars) => translate(text, vars, lang),
  }), [lang]);
  // keyed by language: switching re-renders every page in the new language
  return <LangCtx.Provider value={value}><div key={lang} className="lang-root">{children}</div></LangCtx.Provider>;
}

export const useT = () => useContext(LangCtx);
export const currentLang = () => current;

/** Small toggle: shows the other language's name */
export function LangToggle({ className = 'link' }) {
  const { lang, setLang } = useT();
  return (
    <button type="button" className={className} onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')} lang={lang === 'ar' ? 'en' : 'ar'}>
      {lang === 'ar' ? 'English' : 'العربية'}
    </button>
  );
}
