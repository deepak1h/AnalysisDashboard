from flask import Flask, render_template, request
from neo4j import GraphDatabase
import json
from config import NEO4J_URI, NEO4J_USER, NEO4J_PASSWORD
app = Flask(__name__)

# --- Update your Neo4j Database Credentials Here ---

driver = GraphDatabase.driver(NEO4J_URI, auth=(NEO4J_USER, NEO4J_PASSWORD))

# Define the query (using double {{ }} for Cypher dictionaries so the f-string doesn't break)
Entity_node_R1 = "Taxpayer_prod"
Relation_R1 = "GSTR1_prod"

QUERY = f"""
UNWIND $node_list AS node_gstin

MATCH (main_node:{Entity_node_R1} {{gstin: node_gstin}})

CALL {{
    WITH main_node
    OPTIONAL MATCH (main_node)-[rel:{Relation_R1}]->(neighbor:{Entity_node_R1})
    WITH rel.FY AS fy, neighbor.gstin AS neighbor_gstin, properties(neighbor) AS neighbor_props, rel
    WITH fy, neighbor_gstin, neighbor_props, collect(properties(rel)) AS unaggregated_relations
    WITH fy, CASE WHEN neighbor_gstin IS NOT NULL THEN {{
        neighbor_gstin: neighbor_gstin,
        relations: unaggregated_relations
    }} ELSE NULL END AS neighbor_entry
    WITH fy, collect(neighbor_entry) AS neighbors_list
    WHERE fy IS NOT NULL
    RETURN collect({{
        fy: fy,
        neighbors: [x IN neighbors_list WHERE x IS NOT NULL]
    }}) AS relations_by_fy
}}

CALL {{
    WITH main_node
    OPTIONAL MATCH (main_node)-[:HAS_FY]->(y:FYear)-[:HAS_MONTH]->(m:FMonth)-[:REPORTED_HSN]->(h:HSN_Item)
    WITH y.fy_flag AS fy, m.fp AS month, CASE WHEN h IS NOT NULL THEN {{
             hsn_code: h.hsncod,
             desc: h.desc,
             values: [h.cess, h.taxval, h.cgst, h.igst, h.sgst]
         }} ELSE NULL END AS hsn_entry
    WITH fy, month, collect(hsn_entry) AS hsn_list
    WITH fy, CASE WHEN month IS NOT NULL THEN {{
             month: month,
             hsn_data: [x IN hsn_list WHERE x IS NOT NULL]
         }} ELSE NULL END AS month_entry
    WITH fy, collect(month_entry) AS monthly_hsn_array
    WHERE fy IS NOT NULL
    RETURN collect({{
        fy: fy,
        monthly_hsn: [x IN monthly_hsn_array WHERE x IS NOT NULL]
    }}) AS hsn_by_fy
}}

RETURN 
    main_node.gstin AS gstin,
    properties(main_node) AS node_properties,
    relations_by_fy,
    hsn_by_fy
"""

def fetch_data_from_neo4j(gstin):
    with driver.session() as session:
        # We pass the single GSTIN inside a list as $node_list
        result = session.run(QUERY, node_list=[gstin])
        record = result.single()
        if record:
            return record.data() # Converts the Neo4j record into a standard Python dictionary
        return None

@app.route('/', methods=['GET', 'POST'])
def index():
    data = None
    search_gstin = ""
    error = None

    if request.method == 'POST':
        search_gstin = request.form.get('gstin', '').strip()
        if search_gstin:
            data = fetch_data_from_neo4j(search_gstin)
            f = open("data.json", "w")
            json.dump(data, f)
            f.close()
            if not data:
                error = f"No data found for GSTIN: {search_gstin}"
        else:
            error = "Please enter a valid GSTIN."

    return render_template('index.html', data=data, search_gstin=search_gstin, error=error)

if __name__ == '__main__':
    # Runs the web app on http://127.0.0.1:5000/
    app.run(debug=True)