// Hide the console window in release builds on Windows.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod anchors;
mod commands;
mod explorer;
mod export;
mod features;
mod fontinfo;
mod glyphs;
mod images;
mod import;
mod install;
mod launch;
mod layers;
mod preferences;
mod preview;
mod project;
mod quality;
mod safety;
mod script;
mod settings;
mod spacing;
mod tools;
mod updates;
mod windows;

fn main() {
    // SMO-69: a crash leaves a log in the Kernest folder (nothing is sent anywhere).
    safety::install_crash_log();
    let launch_paths = launch::paths_from_args(std::env::args());
    let launch_links = launch::links_from_args(std::env::args());
    tauri::Builder::default()
        // Must be first: a second launch hands its paths to the running window.
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            launch::on_second_instance(app, argv)
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(commands::AppState::default())
        .manage(settings::SettingsState::default())
        .manage(script::ScriptState::default())
        .manage(project::ProjectState::default())
        .manage(launch::LaunchPaths(std::sync::Mutex::new(launch_paths)))
        .manage(launch::LaunchLinks(std::sync::Mutex::new(launch_links)))
        .on_window_event(windows::on_window_event)
        .invoke_handler(tauri::generate_handler![
            windows::open_preview_window,
            windows::open_glyph_window,
            commands::glyph_sets,
            launch::take_launch_paths,
            launch::take_launch_links,
            commands::new_font,
            commands::open_sample,
            commands::open_font,
            commands::save_font,
            commands::close_font,
            commands::font_view,
            commands::fix_interpolation,
            commands::doc_status,
            commands::glyph_layer,
            commands::update_layer,
            commands::set_metric,
            commands::set_glyph_hints,
            preview::pixel_preview,
            commands::set_undo_context,
            commands::undo,
            commands::redo,
            spacing::text_layout,
            spacing::set_glyph_kerning,
            spacing::kerning_list,
            spacing::set_kerning_pair,
            spacing::tidy_kerning,
            spacing::paste_kerning,
            spacing::set_glyph_groups,
            fontinfo::font_info,
            fontinfo::set_font_info,
            fontinfo::set_hinting,
            fontinfo::set_alignment_zones,
            fontinfo::set_stems,
            fontinfo::set_control_instructions,
            fontinfo::set_ps_hinting,
            fontinfo::set_gasp,
            fontinfo::set_grid,
            fontinfo::set_keyboard_increments,
            fontinfo::set_other_switches,
            fontinfo::set_master_icon,
            fontinfo::set_master_guides,
            fontinfo::set_vertical_metrics,
            fontinfo::set_use_typo_metrics,
            fontinfo::set_export_kern_table,
            fontinfo::set_cid,
            fontinfo::import_cid_mapping,
            fontinfo::clear_cid_mapping,
            fontinfo::set_custom_parameters,
            fontinfo::set_master_custom_parameters,
            fontinfo::set_virtual_masters,
            fontinfo::set_numbers,
            fontinfo::describe_feature_token,
            fontinfo::set_palettes,
            fontinfo::set_master_palettes,
            fontinfo::set_axes,
            fontinfo::add_master,
            fontinfo::preview_foreign_masters,
            fontinfo::add_master_from,
            fontinfo::compare_fonts,
            fontinfo::compare_masters,
            fontinfo::compare_glyph,
            fontinfo::generate_instances,
            fontinfo::update_master,
            fontinfo::remove_master,
            fontinfo::set_instances,
            fontinfo::check_glyph_processing,
            fontinfo::parse_name_records,
            fontinfo::set_variable_fonts,
            fontinfo::set_export_presets,
            fontinfo::set_glyph_order,
            fontinfo::set_font_names,
            fontinfo::set_font_date,
            fontinfo::set_notes,
            fontinfo::compatibility,
            features::features,
            features::set_features,
            features::set_automatic_features,
            features::update_features,
            features::set_feature_order,
            features::feature_snippets,
            features::check_feature_parameters,
            features::preview_feature_import,
            features::import_features,
            features::shape_text,
            export::export_font,
            project::project_new,
            project::project_open,
            project::project_view,
            project::project_set_source,
            project::project_revert,
            project::project_set_instances,
            project::project_set_export_folder,
            project::project_save,
            project::project_close,
            project::project_export,
            safety::take_crash_log,
            safety::open_kernest_folder,
            safety::backup_font,
            settings::set_user_settings,
            export::export_preset,
            quality::check_fonts,
            quality::save_quality_report,
            export::export_ufo,
            import::import_font,
            import::save_glyphs,
            import::import_svg_text,
            import::import_svg_files,
            import::read_metrics_source,
            import::import_metrics,
            glyphs::add_glyphs,
            glyphs::language_coverage,
            glyphs::missing_glyphs,
            glyphs::add_missing,
            glyphs::remove_glyphs,
            glyphs::set_glyph_export,
            glyphs::set_glyph_tags,
            glyphs::set_glyph_note,
            glyphs::set_glyph_unicodes,
            glyphs::set_production_name,
            glyphs::set_glyph_property,
            glyphs::set_color_label,
            glyphs::set_writing_direction,
            glyphs::set_vertical_metric,
            glyphs::set_filters,
            glyphs::evaluate_filter,
            glyphs::rename_glyphs,
            commands::path_operation,
            commands::path_edit,
            commands::suggest_component_name,
            commands::component_from_selection,
            commands::add_pixel_glyph,
            commands::set_pixels,
            commands::set_path_mask,
            commands::hoi_view,
            commands::glyphs_using,
            commands::master_compatibility,
            commands::set_hoi,
            commands::set_tt_hints,
            preview::tt_preview,
            images::set_annotations,
            images::set_layer_image,
            images::drop_images_on_glyphs,
            images::add_layer_image,
            images::layer_image_data,
            glyphs::duplicate_glyphs,
            install::test_install,
            install::test_uninstall,
            install::install_for_user,
            install::export_destinations,
            install::web_preview,
            images::glyph_pictures,
            images::add_glyph_bitmap,
            images::add_glyph_svg,
            images::place_glyph_picture,
            images::remove_glyph_picture,
            commands::reorder_shapes,
            commands::add_path_part,
            commands::set_path_part,
            commands::decompose_parts,
            commands::set_path_stroke,
            commands::set_pen_width,
            commands::expand_strokes,
            commands::set_path_locked,
            commands::set_component_locked,
            commands::set_glyph_locked,
            commands::run_filter,
            commands::filter_preview,
            commands::set_metrics_key,
            commands::glyph_data_files,
            commands::reload_glyph_data,
            commands::update_metrics,
            commands::batch_path_operation,
            commands::batch_transform,
            commands::batch_set_metrics,
            commands::update_metrics_for,
            commands::copy_glyphs,
            commands::paste_special,
            layers::glyph_layers,
            layers::add_brace_layer,
            layers::add_bracket_layers,
            layers::update_layer_position,
            layers::remove_layer,
            layers::add_backup_layer,
            layers::use_backup_layer,
            layers::rename_backup_layer,
            layers::add_color_layer,
            layers::set_color_paint,
            layers::set_master_paint,
            layers::master_color_paint,
            layers::move_color_layer,
            layers::set_smart_axes,
            layers::add_smart_pole,
            commands::set_component_smart,
            anchors::add_anchor,
            anchors::move_anchors,
            anchors::rename_anchor,
            anchors::set_anchor_context,
            anchors::remove_anchors,
            anchors::reset_anchors,
            anchors::set_default_anchors,
            anchors::set_component_align,
            anchors::set_component_anchor,
            anchors::create_composites,
            tools::set_guides,
            tools::set_guide_scope,
            tools::transform,
            tools::align_selection,
            tools::align_preview,
            tools::background_edit,
            tools::update_background,
            tools::measure,
            tools::measure_text_line,
            settings::get_settings,
            settings::set_appearance,
            settings::set_onboarding,
            settings::record_milestone,
            settings::set_update_check,
            updates::check_updates,
            updates::install_update,
            settings::set_plugin_enabled,
            settings::set_shortcut,
            settings::reset_shortcuts,
            settings::set_python_path,
            script::list_scripts,
            script::list_plugins,
            script::run_script,
            script::cancel_script,
            script::run_filter_plugin,
            script::reporter_draw,
            script::open_scripts_folder,
            script::open_plugins_folder,
            script::python_info,
        ])
        .build(tauri::generate_context!())
        .expect("error while running Kernest")
        .run(|_, event| {
            // Test Install fonts last only as long as Kernest runs.
            if let tauri::RunEvent::Exit = event {
                install::remove_test_fonts();
            }
        });
}
