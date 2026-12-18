# Extract customers, products and sales from the Excel workbook to JSON.
# Usage: python3 tools/extract_excel.py workbook.xlsx private/import.json
# Keep the output in private/ — it holds real customer data and is git-ignored.
import openpyxl, json, sys, datetime
wb=openpyxl.load_workbook(sys.argv[1],data_only=True)
cust=[]
for r in wb['العملاء'].iter_rows(min_row=2,values_only=True):
    if not r[0]: continue
    cust.append({"code":str(r[0]).strip(),"name":(r[1] or '').strip(),"phone":(str(r[2]).strip() if r[2] else None),"district":(r[3] or '').strip() or None})
cost={}
for r in wb['تكلفة المنتج'].iter_rows(min_row=1,max_row=20,values_only=True):
    if r[0] and str(r[0]).startswith('P-') and r[0] not in cost: cost[r[0]]=r[7]
prods=[]
for r in wb['المخزون'].iter_rows(min_row=2,values_only=True):
    if not r[0]: continue
    prods.append({"sku":r[0],"name":r[1],"unit_price":r[3],"unit_cost":cost.get(r[0]),"opening_stock":r[4] or 0})
sales=[]
for sheet in ['مياه بسمة','مياه المنهل','الكرتون']:
    ws=wb[sheet]; hdr=[c.value for c in ws[1]]
    ix={h:i for i,h in enumerate(hdr) if h}
    for r in ws.iter_rows(min_row=2,values_only=True):
        if not r[ix['كود العميل']]: continue
        d=r[ix['التاريخ']]
        sales.append({"invoice":r[ix['رقم الفاتورة']],"date":d.date().isoformat() if isinstance(d,datetime.datetime) else d,
          "customer_code":r[ix['كود العميل']],"sku":r[ix['كود الصنف']],"qty":r[ix['الكمية المباعة']],
          "unit_price":r[ix['سعر البيع']],"total":r[ix['الإجمالي']],"paid":r[ix['المدفوع']] or 0,"method":r[ix['طريقة الدفع']]})
json.dump({"customers":cust,"products":prods,"sales":sales},open(sys.argv[2],'w'),ensure_ascii=False,indent=1)
print(len(cust),len(prods),len(sales),sum(s['total'] for s in sales))
