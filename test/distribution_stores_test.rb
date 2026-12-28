require "minitest/autorun"
require "ostruct"

def lane(_name, &run)
  @distribution = run
end

def distribution
  @distribution
end

module UI
  def self.user_error!(message)
    raise message
  end
end

module Supply
  class << self
    attr_accessor :config
  end

  class Client
    def self.make_from_config
      new
    end

    def begin_edit(package_name:)
      @active = true
    end

    def current_edit
      @active
    end

    def abort_current_edit
      @active = false
    end

    def tracks
      { "internal" => 490, "production" => 500 }.map do |name, number|
        release = OpenStruct.new(status: "completed", version_codes: [number.to_s])
        OpenStruct.new(track: name, releases: [release])
      end
    end

    def upload_bundle(_file)
      raise "Upload não permitido neste teste"
    end
  end
end

$LOADED_FEATURES.concat(["supply.rb", "supply/client.rb"])
load File.expand_path("../src/distribution/distribution.rb", __dir__)
DISTRIBUTION = distribution

class TrackTest < Minitest::Test
  def test_rejects_beta_behind_production_before_upload
    ENV.update("MB_TRACK" => "beta", "MB_PLATFORM" => "android", "MB_NUMBER" => "491",
               "MB_APP" => "demo.app", "MB_PACKAGE" => "demo.aab", "MB_KEY" => "demo", "MB_VERSION" => "1.0.0")
    error = assert_raises(RuntimeError) { DISTRIBUTION.call }
    assert_equal "Versão já utilizada", error.message
  end
end
