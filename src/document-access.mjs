// Administrative library visibility: a department grant is valid only while the department is active.
// Keep discovery and direct file retrieval in lockstep. Alias d is the document row.
export const documentScope=`(?=1 OR d.uploaded_by=? OR d.visibility='public' OR (d.visibility='restricted' AND (EXISTS(SELECT 1 FROM document_employee_access x WHERE x.document_id=d.id AND x.employee_id=?) OR EXISTS(SELECT 1 FROM document_department_access x JOIN departments dep ON dep.id=x.department_id AND dep.active=1 JOIN employees e ON e.department_id=dep.id AND e.active=1 WHERE x.document_id=d.id AND e.id=?))))`;
export const documentScopeArgs=u=>[+!!u.owner,u.id,u.id,u.id];
