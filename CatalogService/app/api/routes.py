from fastapi import APIRouter

from app.api import (
    catalog_about,
    catalog_admin,
    catalog_ai,
    catalog_authors,
    catalog_books,
    catalog_content,
    catalog_filters,
    catalog_import,
    catalog_insights,
    catalog_files,
    catalog_notes,
    catalog_playlists,
    catalog_subjects,
    catalog_userbooks,
    circulation,
    kabis,
)

router = APIRouter(prefix="/catalog", tags=["catalog"])

router.include_router(catalog_about.router)
router.include_router(catalog_files.router)
router.include_router(catalog_filters.router)
router.include_router(catalog_books.router)
router.include_router(catalog_authors.router)
router.include_router(catalog_subjects.router)
router.include_router(catalog_playlists.router)
router.include_router(catalog_userbooks.router)
router.include_router(catalog_notes.router)
router.include_router(catalog_insights.router)
router.include_router(catalog_admin.router)
router.include_router(catalog_import.router)
router.include_router(catalog_content.router)
router.include_router(catalog_ai.router)
router.include_router(circulation.router)
router.include_router(kabis.router)
