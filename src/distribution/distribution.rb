lane :distribute do
  app = ENV.fetch("MB_APP")
  number = ENV.fetch("MB_NUMBER")
  version = ENV.fetch("MB_VERSION")
  key = ENV.fetch("MB_KEY")
  beta = ENV.fetch("MB_TRACK") == "beta"
  package = ENV.fetch("MB_PACKAGE")
  if ENV.fetch("MB_PLATFORM") == "android"
    require "supply"
    require "supply/client"
    Supply.config = { json_key: key, timeout: 300, changes_not_sent_for_review: false }
    play = Supply::Client.make_from_config
    play.begin_edit(package_name: app)
    begin
      tracks = play.tracks
      destination = beta ? "internal" : "production"
      current = tracks.find { |track| track.track == destination }
      releases = Array(current&.releases)
      UI.user_error!("Rollout pendente") if releases.any? { |release| release.status != "completed" }
      active = beta ? tracks.flat_map { |track| Array(track.releases) } : releases
      codes = active.flat_map { |release| Array(release.version_codes) }.map(&:to_i)
      UI.user_error!("Versão já utilizada") if codes.any? { |code| code >= number.to_i }
      if beta
        uploaded = play.upload_bundle(package)
        UI.user_error!("Build inesperado") unless uploaded.to_s == number
      else
        internal = tracks.find { |track| track.track == "internal" }
        tested = Array(internal&.releases).any? do |release|
          release.status == "completed" && release.version_codes.map(&:to_s).include?(number)
        end
        UI.user_error!("Build fora da faixa interna") unless tested
      end
      bundles = play.client.list_edit_bundles(app, play.current_edit.id).bundles
      binary = Array(bundles).find { |bundle| bundle.version_code.to_s == number }
      UI.user_error!("Assinatura do arquivo divergente") unless binary&.sha256 == ENV.fetch("MB_DIGEST")
      release = AndroidPublisher::TrackRelease.new(status: "completed", version_codes: [number])
      play.update_track(destination, AndroidPublisher::Track.new(track: destination, releases: [release]))
      play.commit_current_edit!
    ensure
      play.abort_current_edit if play.current_edit
    end
  else
    require "spaceship"
    Spaceship::ConnectAPI.token = Spaceship::ConnectAPI::Token.from_json_file(key)
    record = Spaceship::ConnectAPI::App.find(app)
    UI.user_error!("App não encontrado") unless record && record.bundle_id == app
    builds = Spaceship::ConnectAPI::Build.all(app_id: record.id, platform: "IOS", version: version, build_number: number)
    if beta
      UI.user_error!("Build já enviado") unless builds.empty?
      upload_to_testflight(api_key_path: key, app_identifier: app, ipa: package,
                           skip_submission: true, skip_waiting_for_build_processing: true)
    else
      UI.user_error!("Build indisponível") unless builds.length == 1 && builds.first.processing_state == "VALID" && !builds.first.expired
      upload_to_app_store(api_key_path: key, app_identifier: app, app_version: version, build_number: number,
                          skip_binary_upload: true, skip_metadata: true, skip_screenshots: true,
                          precheck_include_in_app_purchases: false, submit_for_review: true,
                          automatic_release: false, force: true)
    end
  end
end
