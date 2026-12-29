/// <reference path="../pb_data/types.d.ts" />
// statement_files was readable by any signed-in user. Limit it to the
// consultant who owns the parent statement.
migrate((db) => {
  const dao = new Dao(db)
  const c = dao.findCollectionByNameOrId("nm9rqyaiu71c2it")
  const owner = "@request.auth.id != \"\" && statement_id.consultant_id = @request.auth.id"
  c.listRule = c.viewRule = c.createRule = c.updateRule = c.deleteRule = owner
  return dao.saveCollection(c)
}, (db) => {
  const dao = new Dao(db)
  const c = dao.findCollectionByNameOrId("nm9rqyaiu71c2it")
  const any = "@request.auth.id != \"\""
  c.listRule = c.viewRule = c.createRule = c.updateRule = c.deleteRule = any
  return dao.saveCollection(c)
})
